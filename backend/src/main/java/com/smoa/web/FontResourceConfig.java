package com.smoa.web;

import java.time.Duration;

import org.springframework.context.annotation.Configuration;
import org.springframework.http.CacheControl;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration(proxyBeanMethods = false)
public class FontResourceConfig implements WebMvcConfigurer {
    // A font update must use a new versioned directory to invalidate the immutable URL.
    private static final String DIRECTORY = "/assets/fonts/pretendard-1.3.9/";

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler(DIRECTORY + "Pretendard-{weight:Medium|Bold}.subset.woff2")
                .addResourceLocations("classpath:/static" + DIRECTORY)
                .setCacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable());
    }
}
