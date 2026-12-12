package com.findmycrew.config;

import com.findmycrew.model.User;
import com.findmycrew.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
@Profile("dev")
public class DevDataSeeder {

    private static final Logger log = LoggerFactory.getLogger(DevDataSeeder.class);

    @Bean
    public CommandLineRunner seedDevUsers(
        UserRepository userRepository,
        PasswordEncoder encoder,
        DemoProperties demoProperties
    ) {
        return args -> {
            if (demoProperties.isEnabled()
                && !demoProperties.getEmail().isBlank()
                && !demoProperties.getPassword().isBlank()) {
                seedUserIfMissing(
                    userRepository,
                    encoder,
                    demoProperties.getFullName(),
                    demoProperties.getUsername(),
                    demoProperties.getEmail(),
                    demoProperties.getPassword(),
                    demoProperties.getAvatarColor(),
                    demoProperties.getBio()
                );
            }
            seedUserIfMissing(
                userRepository,
                encoder,
                "Maya Lin",
                "maya.lin",
                "maya@findmycrew.app",
                "crewpass123",
                "#4F8460",
                "Trail runner and coffee enthusiast."
            );
        };
    }

    private void seedUserIfMissing(
        UserRepository repo,
        PasswordEncoder encoder,
        String fullName,
        String username,
        String email,
        String rawPassword,
        String avatarColor,
        String bio
    ) {
        if (repo.existsByEmailIgnoreCase(email)) {
            return;
        }
        User user = new User();
        user.setFullName(fullName);
        user.setUsername(username);
        user.setEmail(email);
        user.setPasswordHash(encoder.encode(rawPassword));
        user.setAvatarColor(avatarColor);
        user.setBio(bio);
        repo.save(user);
        log.info("Seeded development user id={}", user.getId());
    }
}
