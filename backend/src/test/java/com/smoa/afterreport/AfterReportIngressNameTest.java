package com.smoa.afterreport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class AfterReportIngressNameTest {
    @Test void organizerAndParticipantUseCanonicalRosterNameAndMemberId() {
        for(String role:List.of("organizer","participant")) {
            var mapper=mock(AfterReportIngressMapper.class);
            when(mapper.members("20261204")).thenReturn(List.of(member(51,"가상성명D","G1")));
            org.mockito.stubbing.Answer<Integer> record=call->{Map<String,Object> row=call.getArgument(0);
                assertThat(row).containsEntry("name","가상성명D").containsEntry("memberId",51L)
                    .containsEntry("regionCode","L3").containsEntry("districtCode","G1");row.put("reportId",71L);return 1;};
            when(mapper.insertManager(anyMap())).thenAnswer(record);when(mapper.insertParticipant(anyMap())).thenAnswer(record);
            var input=new AfterReportIngressService.Input(UUID.randomUUID(),role,"2026-12-04","1타임","가상 장소","가상성명",
                    List.of(new AfterReportIngressService.Range("18:00","19:00")),1L,"organizer".equals(role)?2L:null,
                    null,null,"organizer".equals(role)?List.of(1,1,1,1):List.of(2,2,2,2),"가상 메모");
            new AfterReportIngressService(mapper).save(input);
            verify(mapper).insertTime(argThat(row->row.get("name").equals("가상성명D")&&row.get("memberId").equals(51L)));
        }
    }
    @Test void sameOriginalSubmissionReplaysEvenIfTheRosterNameChanges() {
        var mapper=mock(AfterReportIngressMapper.class);
        when(mapper.members("20261204")).thenReturn(List.of(member(51,"가상성명D","G1")),List.of());
        var previous=new java.util.HashMap<String,Object>();
        when(mapper.insertManager(anyMap())).thenAnswer(call->{
            Map<String,Object> row=call.getArgument(0);
            if(!previous.isEmpty()) throw new org.springframework.dao.DuplicateKeyException("replay");
            row.put("reportId",71L);previous.putAll(row);return 1;
        });
        when(mapper.lockManagerReceipt(anyString())).thenReturn(previous);
        var input=new AfterReportIngressService.Input(UUID.randomUUID(),"organizer","2026-12-04","1타임","가상 장소","가상성명",
                List.of(new AfterReportIngressService.Range("18:00","19:00")),1L,2L,null,null,List.of(1,1,1,1),"");
        var service=new AfterReportIngressService(mapper);
        assertThat(service.save(input).replay()).isFalse();
        assertThat(service.save(input).replay()).isTrue();
        verify(mapper,times(1)).insertTime(anyMap());
    }
    @Test void ambiguousOmittedSuffixDoesNotAssignAnEmployeeOrDistrict() {
        var mapper=mock(AfterReportIngressMapper.class);
        when(mapper.members("20261204")).thenReturn(List.of(member(51,"가상성명D","G1"),member(52,"가상성명A","G2")));
        when(mapper.insertManager(anyMap())).thenAnswer(call->{Map<String,Object> row=call.getArgument(0);
            assertThat(row.get("memberId")).isNull();assertThat(row.get("regionCode")).isNull();
            assertThat(row.get("name")).isEqualTo("가상성명");row.put("reportId",71L);return 1;});
        new AfterReportIngressService(mapper).save(new AfterReportIngressService.Input(UUID.randomUUID(),"organizer","2026-12-04","1타임","가상 장소","가상성명",
                List.of(new AfterReportIngressService.Range("18:00","19:00")),1L,2L,null,null,List.of(1,1,1,1),""));
    }
    private Map<String,Object> member(long id,String name,String district) {return Map.of("memberId",id,"name",name,"regionCode","L3","districtCode",district);}
}
