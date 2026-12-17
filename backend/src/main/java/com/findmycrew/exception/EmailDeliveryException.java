package com.findmycrew.exception;

public class EmailDeliveryException extends RuntimeException {

    private final String code;

    public EmailDeliveryException(String message, Throwable cause) {
        this("EMAIL_DELIVERY_FAILED", message, cause);
    }

    public EmailDeliveryException(String code, String message, Throwable cause) {
        super(message, cause);
        this.code = code;
    }

    public String getCode() {
        return code;
    }
}
