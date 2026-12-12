package com.findmycrew.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@ConfigurationProperties(prefix = "app.security.rate-limit")
public class SecurityProperties {

    private boolean enabled = true;
    private int authRequestsPerMinute = 30;
    private int inviteRequestsPerMinute = 30;
    private int locationRequestsPerMinute = 240;

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public int getAuthRequestsPerMinute() {
        return authRequestsPerMinute;
    }

    public void setAuthRequestsPerMinute(int authRequestsPerMinute) {
        this.authRequestsPerMinute = authRequestsPerMinute;
    }

    public int getInviteRequestsPerMinute() {
        return inviteRequestsPerMinute;
    }

    public void setInviteRequestsPerMinute(int inviteRequestsPerMinute) {
        this.inviteRequestsPerMinute = inviteRequestsPerMinute;
    }

    public int getLocationRequestsPerMinute() {
        return locationRequestsPerMinute;
    }

    public void setLocationRequestsPerMinute(int locationRequestsPerMinute) {
        this.locationRequestsPerMinute = locationRequestsPerMinute;
    }
}
