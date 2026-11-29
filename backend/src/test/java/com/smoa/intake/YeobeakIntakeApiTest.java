package com.smoa.intake;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.junit.jupiter.SpringExtension;
import org.springframework.test.context.web.WebAppConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.smoa.web.GlobalExceptionHandler;

@ExtendWith(SpringExtension.class)
@WebAppConfiguration
@ContextConfiguration(classes = YeobeakIntakeApiTest.Config.class)
@ActiveProfiles("local")
@TestPropertySource(properties = "SMOA_APPLICATION_TOKEN=synthetic-yeobeak-fixture")
class YeobeakIntakeApiTest {
    private static final String BEARER = "Bearer synthetic-yeobeak-fixture";

    @Configuration
    @EnableWebMvc
    @EnableWebSecurity
    @Import({YeobeakIntakeSecurity.class, YeobeakIntakeController.class, GlobalExceptionHandler.class})
    static class Config {
        @Bean
        ObjectMapper json() {
            return new ObjectMapper().findAndRegisterModules().disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
        }

        @Bean
        YeobeakIntakeService service() {
            return mock(YeobeakIntakeService.class);
        }
    }

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired YeobeakIntakeService service;
    private MockMvc mvc;

    @BeforeEach
    void configure() {
        reset(service);
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    @Test
    void deniesMissingWrongOrDuplicatedCredentialBeforeReadingBody() throws Exception {
        var builder = post(YeobeakIntakeSecurity.PATH).contentType(MediaType.APPLICATION_JSON).content("bad json");
        mvc.perform(builder).andExpect(status().isUnauthorized()).andExpect(header().string("WWW-Authenticate", "Bearer"));
        mvc.perform(builder.header(HttpHeaders.AUTHORIZATION, "Bearer wrong")).andExpect(status().isUnauthorized());
        mvc.perform(post(YeobeakIntakeSecurity.PATH).contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.AUTHORIZATION, BEARER, BEARER).content("bad json"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
    }

    @Test
    void acceptsBearerWithoutCsrfWithSafeReceiptAndSupportsReplay() throws Exception {
        String id = YeobeakIntakeServiceTest.ID;
        when(service.accept(any(), anyString())).thenReturn(new YeobeakIntakeService.Accepted(id, true),
                new YeobeakIntakeService.Accepted(id, false));
        var body = json.writeValueAsString(YeobeakIntakeServiceTest.request(YeobeakIntakeServiceTest.VERSION));
        var builder = post(YeobeakIntakeSecurity.PATH).contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.AUTHORIZATION, BEARER).content(body);
        mvc.perform(builder).andExpect(status().isCreated()).andExpect(jsonPath("$.applicationId").value(id))
                .andExpect(jsonPath("$.answers").doesNotExist()).andExpect(jsonPath("$.phone").doesNotExist())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
                .andExpect(cookie().doesNotExist("JSESSIONID"));
        mvc.perform(builder).andExpect(status().isOk()).andExpect(jsonPath("$.applicationId").value(id));
    }

    @Test
    void rejectsOversizedAndInvalidJsonWithoutPassingContentsToService() throws Exception {
        mvc.perform(post(YeobeakIntakeSecurity.PATH).contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.AUTHORIZATION, BEARER).content("x".repeat(16_385)))
                .andExpect(status().isPayloadTooLarge());
        mvc.perform(post(YeobeakIntakeSecurity.PATH).contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.AUTHORIZATION, BEARER).content("{\"answers\":null,\"answers\":null}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_APPLICATION"));
        verifyNoInteractions(service);
    }
}
