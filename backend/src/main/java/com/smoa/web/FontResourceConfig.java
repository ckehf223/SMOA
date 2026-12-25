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
        // Vite의 두 출력 폴더에는 내용 해시가 붙은 파일만 놓는다. HTML과 API는 포함하지 않는다.
        for (String directory : new String[]{"/assets/react/", "/assets/entry/"}) {
            registry.addResourceHandler(directory + "*")
                    .addResourceLocations("classpath:/static" + directory)
                    .setCacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable());
        }
        registry.addResourceHandler(DIRECTORY + "Pretendard-{weight:Medium|Bold}.subset.woff2")
                .addResourceLocations("classpath:/static" + DIRECTORY)
                .setCacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable());
    }
}
