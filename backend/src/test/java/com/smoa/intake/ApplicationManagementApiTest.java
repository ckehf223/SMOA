package com.smoa.intake;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.mock.web.MockHttpServletRequest;
import com.fasterxml.jackson.databind.*;
import com.smoa.access.AccessGrant;
import com.smoa.permission.*;
import com.smoa.program.ProgramAction;
import com.smoa.security.*;
import com.smoa.web.GlobalExceptionHandler;

class ApplicationManagementApiTest {
    final ObjectMapper json=new ObjectMapper().findAndRegisterModules().disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
    final ApplicationManagementService service=mock(ApplicationManagementService.class);
    MockMvc mvc;
    final String id=ApplicationManagementServiceTest.ID;
    @BeforeEach void setup(){
        var grant=new AccessGrant(null,"test","test",true,false,Map.of("yeobeakApplications",new ActionPermission(true,true,true,false)),Map.of(),DataScope.all());
        SecurityContextHolder.getContext().setAuthentication(new AccountAuthentication(grant));
        mvc=MockMvcBuilders.standaloneSetup(new YeobeakApplicationController(mock(YeobeakApplicationService.class),service))
                .setMessageConverters(new MappingJackson2HttpMessageConverter(json)).setControllerAdvice(new GlobalExceptionHandler()).build();
    }
    @AfterEach void cleanup(){SecurityContextHolder.clearContext();}
    @Test void registrationAndPublishingUseTheirDedicatedRoutesAndReceiveTheSubmittedForm()throws Exception{
        var input=new ApplicationManagementServiceTest().request(true);
        var result=new ApplicationManagementService.State(id,"draft",true,false,true,null,null,null);
        when(service.create(any(),eq("yeobeakApplications"),any())).thenReturn(result);
        mvc.perform(post("/api/programs/yeobeakApplications/items").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.applied").value(false));
        var captured=ArgumentCaptor.forClass(ApplicationManagementService.Create.class);
        verify(service).create(any(),eq("yeobeakApplications"),captured.capture());
        assertThat(captured.getValue().submittedAt()).isEqualTo(input.submittedAt());assertThat(captured.getValue().answers().phone()).isEqualTo("01000001234");
        mvc.perform(post("/api/programs/yeobeakApplications/items/"+id+"/apply").contentType(MediaType.APPLICATION_JSON)
                .content("{\"revision\":\"draft\",\"date\":\"2026-12-02\",\"regionCode\":\"R1\",\"districtCode\":\"D1\",\"destination\":\"DAILY\",\"employeeId\":\"8\"}"))
                .andExpect(status().isOk());
        verify(service).publish(any(),eq("yeobeakApplications"),eq(id),eq(new ApplicationManagementService.Publish("draft","2026-12-02","R1","D1","8","DAILY")));
    }
    @Test void deletionRequiresTheRevisionBodyAndReturnsNoContent()throws Exception{
        mvc.perform(delete("/api/programs/yeobeakApplications/items/"+id).contentType(MediaType.APPLICATION_JSON).content("{\"revision\":\"draft\"}"))
                .andExpect(status().isNoContent());
        verify(service).delete(any(),eq("yeobeakApplications"),eq(id),eq(new ApplicationManagementService.Delete("draft")));
        mvc.perform(delete("/api/programs/yeobeakApplications/items/"+id)).andExpect(status().isBadRequest());
    }
    @Test void editingHelperReadsUseWritePermissionAndWriteScope(){
        for(String program:List.of("yeobeakApplications","applicationReview"))for(String suffix:List.of("entry-options","items/"+id+"/management")){
            var request=new MockHttpServletRequest("GET","/api/programs/"+program+"/"+suffix);
            assertThat(ProgramAuthorizationManagers.programRequest(request).action()).isEqualTo(ProgramAction.WRITE);
        }
    }
}
