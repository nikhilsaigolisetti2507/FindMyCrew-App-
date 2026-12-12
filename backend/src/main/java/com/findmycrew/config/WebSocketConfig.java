package com.findmycrew.config;

import com.findmycrew.websocket.OutboundRoomSecurityInterceptor;
import com.findmycrew.websocket.StompAuthChannelInterceptor;
import java.nio.charset.StandardCharsets;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.lang.Nullable;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.messaging.StompSubProtocolErrorHandler;

@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final StompAuthChannelInterceptor stompAuthChannelInterceptor;
    private final OutboundRoomSecurityInterceptor outboundRoomSecurityInterceptor;
    private final CorsProperties corsProperties;

    public WebSocketConfig(
        StompAuthChannelInterceptor stompAuthChannelInterceptor,
        OutboundRoomSecurityInterceptor outboundRoomSecurityInterceptor,
        CorsProperties corsProperties
    ) {
        this.stompAuthChannelInterceptor = stompAuthChannelInterceptor;
        this.outboundRoomSecurityInterceptor = outboundRoomSecurityInterceptor;
        this.corsProperties = corsProperties;
    }

    @Bean
    public TaskScheduler webSocketHeartBeatScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("fmc-ws-heartbeat-");
        scheduler.initialize();
        return scheduler;
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        CorsConfiguration cors = corsProperties.buildCorsConfiguration();
        var registration = registry.addEndpoint("/ws");
        if (cors.getAllowedOrigins() != null && !cors.getAllowedOrigins().isEmpty()) {
            registration.setAllowedOrigins(cors.getAllowedOrigins().toArray(String[]::new));
        } else if (cors.getAllowedOriginPatterns() != null && !cors.getAllowedOriginPatterns().isEmpty()) {
            registration.setAllowedOriginPatterns(
                cors.getAllowedOriginPatterns().toArray(String[]::new)
            );
        }
        registry.setErrorHandler(stompErrorHandler());
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry config) {
        config.enableSimpleBroker("/topic", "/queue")
            .setHeartbeatValue(new long[]{10000L, 10000L})
            .setTaskScheduler(webSocketHeartBeatScheduler());
        config.setApplicationDestinationPrefixes("/app");
        config.setUserDestinationPrefix("/user");
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(stompAuthChannelInterceptor);
    }

    @Override
    public void configureClientOutboundChannel(ChannelRegistration registration) {
        registration.interceptors(outboundRoomSecurityInterceptor);
    }

    @Bean
    public StompSubProtocolErrorHandler stompErrorHandler() {
        return new StompSubProtocolErrorHandler() {
            @Override
            public Message<byte[]> handleClientMessageProcessingError(
                @Nullable Message<byte[]> clientMessage,
                Throwable ex
            ) {
                Throwable cause = ex.getCause() != null ? ex.getCause() : ex;
                String msg = cause.getMessage() != null
                    ? cause.getMessage()
                    : "WebSocket authorization error.";

                StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.ERROR);
                accessor.setMessage(msg);
                accessor.setLeaveMutable(true);

                return MessageBuilder.createMessage(
                    msg.getBytes(StandardCharsets.UTF_8),
                    accessor.getMessageHeaders()
                );
            }
        };
    }
}
