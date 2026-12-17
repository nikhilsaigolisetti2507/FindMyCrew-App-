package com.findmycrew.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.config.DemoProperties;
import com.findmycrew.dto.DirectionsResponseDto;
import com.findmycrew.dto.UserDto;
import com.findmycrew.model.User;
import com.findmycrew.repository.RoomMemberRepository;
import com.findmycrew.repository.UserRepository;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.mock.env.MockEnvironment;

class ProductionImprovementsTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void osrmAndGoogleDirectionsIncludeParsedTurnByTurnNavigationSteps() {
        DirectionsService osrmService = new DirectionsService(
            objectMapper,
            "",
            uri -> {
                assertTrue(uri.toString().contains("steps=true"));
                return new DirectionsService.HttpPayload(
                    200,
                    """
                    {
                      "code": "Ok",
                      "routes": [
                        {
                          "distance": 1240.0,
                          "duration": 185.0,
                          "geometry": {
                            "type": "LineString",
                            "coordinates": [[78.4860, 17.3850], [78.4860, 17.3890], [78.4900, 17.3890]]
                          },
                          "legs": [
                            {
                              "steps": [
                                {
                                  "distance": 450.0,
                                  "duration": 65.0,
                                  "name": "Necklace Road",
                                  "maneuver": {
                                    "type": "turn",
                                    "modifier": "right",
                                    "location": [78.4860, 17.3850]
                                  }
                                },
                                {
                                  "distance": 0.0,
                                  "duration": 0.0,
                                  "name": "Hussain Sagar",
                                  "maneuver": {
                                    "type": "arrive",
                                    "location": [78.4900, 17.3890]
                                  }
                                }
                              ]
                            }
                          ]
                        }
                      ]
                    }
                    """
                );
            }
        );

        DirectionsResponseDto osrmRes = osrmService.getDirections(17.3850, 78.4860, 17.3890, 78.4900, "driving");
        assertEquals(2, osrmRes.routes().get(0).steps().size());
        assertEquals("Turn right onto Necklace Road", osrmRes.routes().get(0).steps().get(0).instruction());
        assertEquals("right", osrmRes.routes().get(0).steps().get(0).maneuverModifier());
        assertEquals("arrive", osrmRes.routes().get(0).steps().get(1).maneuverType());

        DirectionsService googleService = new DirectionsService(
            objectMapper,
            "fake-key",
            uri -> new DirectionsService.HttpPayload(
                200,
                """
                {
                  "status": "OK",
                  "routes": [
                    {
                      "summary": "Ring Road",
                      "overview_polyline": { "points": "_p~iF~ps|U_ulLnnqC_mqNvxq`@" },
                      "legs": [
                        {
                          "distance": { "value": 980 },
                          "duration": { "value": 140 },
                          "steps": [
                            {
                              "html_instructions": "Turn <b>left</b> onto <b>Main St</b>",
                              "maneuver": "turn-left",
                              "distance": { "value": 980 },
                              "duration": { "value": 140 },
                              "start_location": { "lat": 37.7749, "lng": -122.4194 },
                              "end_location": { "lat": 37.8029, "lng": -122.4484 }
                            }
                          ]
                        }
                      ]
                    }
                  ]
                }
                """
            )
        );
        DirectionsResponseDto googleRes = googleService.getDirections(37.7749, -122.4194, 37.8029, -122.4484, "driving");
        assertEquals(1, googleRes.routes().get(0).steps().size());
        assertEquals("Turn left onto Main St", googleRes.routes().get(0).steps().get(0).instruction());
    }

    @Test
    void searchUsersFiltersDemoAndSyntheticTestAccountsOutInNonTestRuntime() {
        UserRepository userRepo = mock(UserRepository.class);
        RoomMemberRepository memberRepo = mock(RoomMemberRepository.class);
        UserService userService = new UserService(userRepo, memberRepo);

        DemoProperties demoProps = new DemoProperties();
        demoProps.setEnabled(false);
        demoProps.setEmail("alex@findmycrew.app");
        userService.setDemoProperties(demoProps);

        MockEnvironment devEnv = new MockEnvironment();
        devEnv.setActiveProfiles("dev");
        userService.setEnvironment(devEnv);

        User realUser = new User();
        realUser.setId(UUID.randomUUID());
        realUser.setFullName("Anil Kumar");
        realUser.setUsername("anilkumar");
        realUser.setEmail("anil@gmail.com");

        User demoUser = new User();
        demoUser.setId(UUID.randomUUID());
        demoUser.setFullName("Alex Mercer");
        demoUser.setUsername("alex.mercer");
        demoUser.setEmail("alex@findmycrew.app");

        User testUser = new User();
        testUser.setId(UUID.randomUUID());
        testUser.setFullName("Target Tester Alpha");
        testUser.setUsername("alpha");
        testUser.setEmail("alpha_123@findmycrew.test");

        User e2eUser = new User();
        e2eUser.setId(UUID.randomUUID());
        e2eUser.setFullName("E2E User A");
        e2eUser.setUsername("e2ea");
        e2eUser.setEmail("e2e_a_999@findmycrew.app");

        when(userRepo.findAll(any(Pageable.class)))
            .thenReturn(new PageImpl<>(List.of(realUser, demoUser, testUser, e2eUser)));

        List<UserDto> discovered = userService.searchUsers(UUID.randomUUID(), "", null);
        assertEquals(1, discovered.size());
        assertEquals("anil@gmail.com", discovered.get(0).email());
        assertFalse(discovered.stream().anyMatch(u -> u.email().contains("@findmycrew.test")));
    }
}
