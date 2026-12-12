package com.findmycrew.controller;

import com.findmycrew.config.DemoProperties;
import java.sql.Connection;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import javax.sql.DataSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/health")
public class HealthController {

    private final DataSource dataSource;
    private final DemoProperties demoProperties;

    public HealthController(DataSource dataSource, DemoProperties demoProperties) {
        this.dataSource = dataSource;
        this.demoProperties = demoProperties;
    }

    @GetMapping(produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<Map<String, Object>> health() {
        return buildHealthResponse();
    }

    @GetMapping(value = "/details", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<Map<String, Object>> details() {
        return buildHealthResponse();
    }

    private ResponseEntity<Map<String, Object>> buildHealthResponse() {
        Map<String, Object> db = new LinkedHashMap<>();
        boolean dbConnected = false;

        try (Connection connection = dataSource.getConnection()) {
            dbConnected = connection.isValid(2);
            db.put("connected", dbConnected);
            db.put("product", connection.getMetaData().getDatabaseProductName());
            db.put("version", connection.getMetaData().getDatabaseProductVersion());
        } catch (Exception ex) {
            db.put("connected", false);
            db.put("error", "Database connection check failed.");
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("status", dbConnected ? "UP" : "DOWN");
        payload.put("application", "FindMyCrew");
        payload.put("message", dbConnected
            ? "FindMyCrew Backend is Running!"
            : "FindMyCrew backend is running, but the database is unavailable.");
        payload.put("service", "findmycrew-backend");
        payload.put("demoEnabled", demoProperties.isEnabled());
        payload.put("database", db);
        payload.put("timestamp", Instant.now().toString());

        HttpStatus httpStatus = dbConnected ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE;
        return ResponseEntity.status(httpStatus).body(payload);
    }
}
