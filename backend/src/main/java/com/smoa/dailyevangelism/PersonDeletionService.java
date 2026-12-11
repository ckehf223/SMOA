package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.records.Person;
import com.smoa.records.RecordsService;
import com.smoa.records.PersonDeletionMapper;
import com.smoa.program.ProgramAction;

/** Reversible visibility change. Master rows, applications, calls and confirmed reports stay intact. */
@Service
@Profile({"local","prod"})
public class PersonDeletionService {
    private final RecordsService people;
    private final DailyEvangelismRepository daily;
    private final DailyEvangelismService reports;
    private final PersonDeletionMapper store;
    private final ObjectMapper json;
    private final String library;
    public PersonDeletionService(RecordsService people,DailyEvangelismRepository daily,DailyEvangelismService reports,
            PersonDeletionMapper store,ObjectMapper json,LibraryContext library) {
        this.people=people;this.daily=daily;this.reports=reports;this.store=store;this.json=json;this.library=library.id();
    }
    public record Request(String revision,String reason) {}
    public record Event(String action,String at,String actor,String reason) {}
    public record State(String state,String revision,List<String> sheetIds,List<Event> history) {}
    public record View(boolean deleted,String revision,Map<String,Long> linked,long pendingDrafts) {}

    @Transactional(readOnly=true)
    public View preview(AccessGrant grant,String id) {
        require(grant,ProgramAction.READ);
        requireCanonicalStorage();
        var person=people.getPerson(grant,id);
        var state=state(id);
        return new View(person.deleted(),revision(person,state),daily.deletionImpact(number(id)),store.pendingDrafts(query(id)));
    }
    @Transactional
    public View change(AccessGrant grant,String id,Request input,boolean restore) {
        require(grant,ProgramAction.WRITE);
        requireCanonicalStorage();
        if(input==null||input.revision()==null||input.revision().isBlank())throw invalid("대상자를 다시 조회해 주세요.");
        String reason=Objects.toString(input.reason(),"").strip();
        if(reason.isBlank()||reason.length()>500)throw invalid("삭제·복구 사유를 1~500자로 입력해 주세요.");
        reason=com.smoa.callingsheet.PhoneMasker.mask(reason).text();
        daily.lockDeletionWrites();
        var person=people.getPerson(grant,id);
        daily.lockDistrict(person.districtKey());
        // The business lock serializes edits, imports and deletion. Re-read only after acquiring it.
        person=people.getPerson(grant,id);
        var before=state(id);
        if(!input.revision().equals(revision(person,before)))throw ApiException.conflict("VERSION_CONFLICT","대상자가 변경되었습니다. 다시 조회해 주세요.");
        if(person.deleted()!=restore)throw ApiException.conflict("PERSON_DELETE_STATE","이미 처리된 대상자입니다. 다시 조회해 주세요.");
        reports.requireEditable(grant,person.districtKey(),LocalDate.now(ZoneId.of("Asia/Seoul")));
        if(store.pendingDrafts(query(id))>0)throw ApiException.conflict("PERSON_DRAFT_PENDING","이 대상자에 작성 중인 일보 변경이 있습니다. 먼저 저장 확정하거나 변경을 취소해 주세요.");
        var history=new ArrayList<Event>(before==null?List.of():before.history());
        history.add(new Event(restore?"RESTORE":"DELETE",java.time.Instant.now().toString(),grant.accountId(),reason));
        var sheets=restore&&before!=null?before.sheetIds():daily.verifiedUnlinkedSheetIds(number(id)).stream().map(Object::toString).toList();
        var next=new State(restore?"RESTORED":"DELETED",UUID.randomUUID().toString(),sheets,List.copyOf(history));
        var values=query(id);values.put("value",encode(next));values.put("stamp",AuditStamp.current());
        if(store.save(values)<1)throw new IllegalStateException("대상자 삭제 이력을 저장하지 못했습니다.");
        return new View(!restore,revision(person,next),daily.deletionImpact(number(id)),0);
    }
    private State state(String id) {String raw=store.read(query(id));try{return raw==null?null:json.readValue(raw,State.class);}catch(Exception e){throw new IllegalStateException("대상자 삭제 이력을 확인할 수 없습니다.");}}
    private String encode(State state){try{return json.writeValueAsString(state);}catch(Exception e){throw new IllegalStateException("대상자 삭제 이력을 저장할 수 없습니다.");}}
    private String revision(Person person,State state) {
        var fields=new java.util.EnumMap<com.smoa.records.PersonField,Object>(com.smoa.records.PersonField.class);
        fields.putAll(person.values());fields.remove(com.smoa.records.PersonField.DELETED);
        try{return org.apache.commons.codec.digest.DigestUtils.sha256Hex(json.writeValueAsBytes(List.of(person.id(),fields,
            Objects.toString(person.updatedAt(),""),state==null?"":state.revision())));}catch(Exception e){throw new IllegalStateException(e);}
    }
    private Map<String,Object> query(String id){number(id);return new HashMap<>(Map.of("libraryId",library,"code","PDEL1_"+id,"personId",id));}
    private void requireCanonicalStorage(){
        if(!Boolean.TRUE.equals(people.options().get("canonicalPeopleReadOnly")))
            throw new ApiException(org.springframework.http.HttpStatus.METHOD_NOT_ALLOWED,"CANONICAL_PEOPLE_REQUIRED","이 자료는 기존 대상자 삭제 기능을 사용해 주세요.");
    }
    private static long number(String id){try{long n=Long.parseLong(id);if(n>0)return n;}catch(Exception ignored){}throw invalid("대상자를 확인해 주세요.");}
    private static void require(AccessGrant grant,ProgramAction action){if(grant==null||!grant.canAll("people",ProgramAction.READ,action))throw ApiException.forbidden("PERSON_DELETE_DENIED","대상자 관리 권한이 필요합니다.");}
    private static ApiException invalid(String message){return ApiException.badRequest("INVALID_PERSON_DELETE",message);}
}
