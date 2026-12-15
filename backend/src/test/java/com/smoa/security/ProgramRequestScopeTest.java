package com.smoa.security;

import static org.assertj.core.api.Assertions.assertThat;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;
import com.smoa.program.ProgramAction;

class ProgramRequestScopeTest {
    @ParameterizedTest
    @CsvSource({
        "GET,people/items,READ", "GET,people/items/1/deletion,READ", "GET,people/items/1/edit-phone,WRITE",
        "GET,people/target-editor/options,WRITE", "HEAD,dailyEvangelism/target-editor/items/1,WRITE",
        "GET,activities/time-segments/members,WRITE", "GET,activities/time-segments/1,WRITE",
        "GET,callingManage/targets,WRITE", "GET,callingSheet/targets,WRITE", "GET,callingSheet/members,READ",
        "GET,callingSheetNotion/targets,WRITE", "HEAD,callingSheetNotion/targets,WRITE",
        "GET,callingSheetNotion/members,READ", "GET,callingSheetNotion/items,READ",
        "GET,callingSheetNotion/notion/views,READ", "PUT,callingSheetNotion/notion/views,WRITE",
        "GET,callingSheetNotion/notion/result-options,READ", "PUT,callingSheetNotion/notion/result-options,WRITE",
        "GET,callingSheetNotion/export/items.xlsx,EXPORT", "POST,callingSheetNotion/items,WRITE",
        "GET,applicationReview/assignment-options,WRITE", "GET,applicationReview/items/1/resubmission,WRITE",
        "GET,dailyEvangelism/data/holds/1/resubmission-options,WRITE", "GET,afterOrganizer/items/1/name-options,WRITE",
        "GET,people/export/items.xlsx,EXPORT", "POST,daily/export/clean.xlsx,EXPORT",
        "POST,daily/workbook/context,READ", "POST,daily/workbook/inspect,READ", "POST,people/items,WRITE"
    })
    void editingHelpersAndReadOnlyPostsHaveExplicitActionScopes(String method,String route,ProgramAction action) {
        var request=new MockHttpServletRequest(method,"/api/programs/"+route);
        var target=ProgramAuthorizationManagers.programRequest(request);
        assertThat(target.programId()).isEqualTo(route.substring(0,route.indexOf('/')));
        assertThat(target.action()).isEqualTo(action);
    }

    @ParameterizedTest
    @CsvSource({
        "callingSheet,includeDeleted,true", "callingSheet,includeDeleted,1", "callingSheet,includeDeleted,yes",
        "callingSheet,includeDeleted,on", "callingSheet,trash,TRUE",
        "callingSheetNotion,includeDeleted,true", "callingSheetNotion,includeDeleted,1", "callingSheetNotion,includeDeleted,yes",
        "callingSheetNotion,includeDeleted,on", "callingSheetNotion,trash,TRUE"
    })
    void trashAndDeletedItemPreviewsUseWriteScope(String program,String name,String value) {
        var request=new MockHttpServletRequest("GET","/api/programs/"+program+"/items/1");
        request.setParameter(name,value);
        var target=ProgramAuthorizationManagers.programRequest(request);
        assertThat(target.programId()).isEqualTo(program);
        assertThat(target.action()).isEqualTo(ProgramAction.WRITE);
    }
}
