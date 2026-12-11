package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.permission.*;
import com.smoa.records.*;

class PersonDeletionServiceTest {
    final RecordsService people=mock(RecordsService.class);
    final DailyEvangelismRepository repo=mock(DailyEvangelismRepository.class);
    final DailyEvangelismService reports=mock(DailyEvangelismService.class);
    final PersonDeletionMapper store=mock(PersonDeletionMapper.class);
    final AtomicReference<String> metadata=new AtomicReference<>();
    final ObjectMapper json=new ObjectMapper().findAndRegisterModules();
    PersonDeletionService service;
    AccessGrant grant(boolean write){return new AccessGrant(new Account("u","user","가상사용자","pkg","unused",true,1),"pkg","pkg",true,false,
        Map.of("people",new ActionPermission(true,true,write,true)),Map.of(),DataScope.org(List.of(new DistrictKey("R","D"))));}
    Person person(boolean deleted){return new Person("101",null,Map.of(PersonField.NAME,"가상대상",PersonField.REGION_CODE,"R",PersonField.DISTRICT_CODE,"D",PersonField.STAGE,"HA",PersonField.DELETED,deleted),null,false,0,"2026-12-01","2026-12-11");}
    @BeforeEach void setup()throws Exception{
        var library=mock(LibraryContext.class);when(library.id()).thenReturn("L");
        when(people.options()).thenReturn(Map.of("canonicalPeopleReadOnly",true));
        when(store.read(anyMap())).thenAnswer(i->metadata.get());
        when(store.save(anyMap())).thenAnswer(i->{metadata.set(i.<Map<String,Object>>getArgument(0).get("value").toString());return 1;});
        when(people.getPerson(any(),eq("101"))).thenAnswer(i->person(metadata.get()!=null&&json.readTree(metadata.get()).path("state").asText().equals("DELETED")));
        when(repo.deletionImpact(101)).thenReturn(Map.of("people",1L,"calls",4L));
        when(repo.verifiedUnlinkedSheetIds(101)).thenReturn(List.of(901L));
        service=new PersonDeletionService(people,repo,reports,store,json,library);
    }
    @Test void laterStageDeletionAndRestoreOnlyWriteVisibilityMetadataAndKeepHistory()throws Exception{
        var g=grant(true);var preview=service.preview(g,"101");
        var removed=service.change(g,"101",new PersonDeletionService.Request(preview.revision(),"오기입 확인"),false);
        assertThat(service.preview(g,"101").deleted()).isTrue();
        assertThat(removed.revision()).isEqualTo(service.preview(g,"101").revision());
        assertThat(json.readTree(metadata.get()).path("sheetIds").get(0).asText()).isEqualTo("901");
        var restored=service.change(g,"101",new PersonDeletionService.Request(removed.revision(),"다시 확인"),true);
        assertThat(service.preview(g,"101").deleted()).isFalse();
        assertThat(restored.revision()).isEqualTo(service.preview(g,"101").revision());
        assertThat(json.readTree(metadata.get()).path("history").size()).isEqualTo(2);
        verify(repo,never()).deleteNewFinding(any(),anyLong(),any());verify(repo,never()).saveDraft(any(),any(),any(),any());
        verify(reports,never()).refreshConfirmed(any(),any(),any());
    }
    @Test void readOnlyOutOfScopeAndStaleRequestsCannotChangeMetadata(){
        assertThatThrownBy(()->service.change(grant(false),"101",new PersonDeletionService.Request("x","사유"),false)).isInstanceOf(ApiException.class);
        var g=grant(true);assertThatThrownBy(()->service.change(g,"101",new PersonDeletionService.Request("old","사유"),false)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("VERSION_CONFLICT");
        when(people.getPerson(any(),eq("102"))).thenThrow(ApiException.notFound("없음"));
        assertThatThrownBy(()->service.preview(g,"102")).isInstanceOf(ApiException.class);verify(store,never()).save(anyMap());
    }
    @Test void pendingDraftAndConfirmedDayBlockWithoutTouchingOriginalData(){
        var g=grant(true);var revision=service.preview(g,"101").revision();when(store.pendingDrafts(anyMap())).thenReturn(1L);
        assertThatThrownBy(()->service.change(g,"101",new PersonDeletionService.Request(revision,"사유"),false)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("PERSON_DRAFT_PENDING");
        when(store.pendingDrafts(anyMap())).thenReturn(0L);doThrow(ApiException.conflict("REPORT_CONFIRMED","확정")).when(reports).requireEditable(eq(g),any(),any());
        assertThatThrownBy(()->service.change(g,"101",new PersonDeletionService.Request(revision,"사유"),false)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
        verify(store,never()).save(anyMap());
    }
    @Test void legacyStorageCannotCreateVisibilityKeysForUnrelatedCanonicalIdentifiers(){
        when(people.options()).thenReturn(Map.of("canonicalPeopleReadOnly",false));
        assertThatThrownBy(()->service.preview(grant(true),"101")).isInstanceOf(ApiException.class).extracting("code").isEqualTo("CANONICAL_PEOPLE_REQUIRED");
        assertThatThrownBy(()->service.change(grant(true),"101",new PersonDeletionService.Request("x","사유"),false)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("CANONICAL_PEOPLE_REQUIRED");
        verify(store,never()).save(anyMap());verify(repo,never()).lockDeletionWrites();
    }
}
