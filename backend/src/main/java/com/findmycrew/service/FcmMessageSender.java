package com.findmycrew.service;

public interface FcmMessageSender {

    enum SendOutcome {
        SENT,
        NOT_CONFIGURED,
        INVALID_TOKEN,
        TRANSIENT_FAILURE
    }

    boolean isReady();

    SendOutcome sendToToken(String fcmToken, PushNotificationPayload payload);
}
