package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.controller.AppDownloadController;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class AppDownloadControllerIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void whenApkUnconfigured_returnsUnavailableMetadataAnd404() throws Exception {
        ResponseEntity<String> infoRes = restTemplate.getForEntity(
            "http://localhost:" + port + "/api/app/download/android/info",
            String.class
        );
        assertEquals(HttpStatus.OK, infoRes.getStatusCode());
        JsonNode info = objectMapper.readTree(infoRes.getBody());
        assertFalse(info.get("available").asBoolean());
        assertEquals("FindMyCrew.apk", info.get("filename").asText());
        assertEquals("/api/app/download/android", info.get("downloadPath").asText());

        ResponseEntity<String> downloadRes = restTemplate.getForEntity(
            "http://localhost:" + port + "/api/app/download/android",
            String.class
        );
        assertEquals(HttpStatus.NOT_FOUND, downloadRes.getStatusCode());
        JsonNode err = objectMapper.readTree(downloadRes.getBody());
        assertEquals("APK_UNAVAILABLE", err.get("code").asText());
    }

    @Test
    void directController_rejectsDebugApkAndBuildArtifactPaths(@TempDir Path tempDir) throws IOException {
        Path debugApk = tempDir.resolve("app-debug.apk");
        byte[] sampleApkBytes = new byte[] {0x50, 0x4B, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00};
        Files.write(debugApk, sampleApkBytes);

        AppDownloadController debugRejected = new AppDownloadController(
            debugApk.toString(),
            "FindMyCrew.apk",
            "2.4.0"
        );
        var debugInfo = debugRejected.getAndroidDownloadInfo();
        assertFalse(debugInfo.getBody().available());
        assertEquals(HttpStatus.NOT_FOUND, debugRejected.downloadAndroidApk().getStatusCode());

        Path buildFolderApk = tempDir.resolve("build/outputs/apk/release/FindMyCrew.apk");
        Files.createDirectories(buildFolderApk.getParent());
        Files.write(buildFolderApk, sampleApkBytes);

        AppDownloadController buildRejected = new AppDownloadController(
            buildFolderApk.toString(),
            "FindMyCrew.apk",
            "2.4.0"
        );
        assertFalse(buildRejected.getAndroidDownloadInfo().getBody().available());
        assertEquals(HttpStatus.NOT_FOUND, buildRejected.downloadAndroidApk().getStatusCode());
    }

    @Test
    void directController_streamsVerifiedReleaseApkWithExpectedHeaders(@TempDir Path tempDir)
        throws IOException {
        Path releaseDir = tempDir.resolve("releases");
        Files.createDirectories(releaseDir);
        Path releaseApk = releaseDir.resolve("FindMyCrew-v2.4.0-release.apk");
        byte[] expectedBytes = "PK\u0003\u0004FindMyCrewSignedReleasePayload".getBytes(
            StandardCharsets.UTF_8
        );
        Files.write(releaseApk, expectedBytes);

        AppDownloadController controller = new AppDownloadController(
            releaseApk.toString(),
            "FindMyCrew.apk",
            "2.4.0"
        );

        var infoResponse = controller.getAndroidDownloadInfo();
        assertEquals(HttpStatus.OK, infoResponse.getStatusCode());
        assertNotNull(infoResponse.getBody());
        assertTrue(infoResponse.getBody().available());
        assertEquals(expectedBytes.length, infoResponse.getBody().sizeBytes());
        assertEquals("FindMyCrew.apk", infoResponse.getBody().filename());

        ResponseEntity<?> downloadResponse = controller.downloadAndroidApk();
        assertEquals(HttpStatus.OK, downloadResponse.getStatusCode());
        assertEquals(
            "application/vnd.android.package-archive",
            String.valueOf(downloadResponse.getHeaders().getContentType())
        );
        assertEquals(
            "FindMyCrew.apk",
            downloadResponse.getHeaders().getContentDisposition().getFilename()
        );
        assertTrue(downloadResponse.getBody() instanceof Resource);
        Resource bodyResource = (Resource) downloadResponse.getBody();
        byte[] streamed = bodyResource.getInputStream().readAllBytes();
        assertArrayEquals(expectedBytes, streamed);
    }

    @Test
    void headRequestIsPermittedWithoutAuth() {
        ResponseEntity<Void> headRes = restTemplate.exchange(
            "http://localhost:" + port + "/api/app/download/android",
            HttpMethod.HEAD,
            HttpEntity.EMPTY,
            Void.class
        );
        assertEquals(HttpStatus.NOT_FOUND, headRes.getStatusCode());
    }
}
