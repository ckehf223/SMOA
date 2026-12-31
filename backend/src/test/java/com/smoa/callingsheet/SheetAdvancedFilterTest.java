package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import com.smoa.access.AccessGrant;
import com.smoa.account.*;
import com.smoa.callingsheet.memory.MemoryCallingSheetRepository;
import com.smoa.callingsheet.persistence.CallingSheetMapper;
import com.smoa.common.ApiException;
import com.smoa.crypto.ContactVault;
import com.smoa.permission.*;
import com.smoa.reference.memory.MemoryReferenceRepository;

class SheetAdvancedFilterTest {
    private static final ScopeSpec ALL = new ScopeSpec(true, Set.of(new DistrictKey("R1","D1")));
    private static final Configuration CONFIG = new Configuration();
    private static SheetQuery query() { return new SheetQuery(null,null,null,null,null,null,null,null,null,null,null,null,null,null,false,"foundDate",true,0,25); }
    private static SheetRow row(long id, String name, String date, String caller) {
        return new SheetRow(id,null,"1차",date,"부재",name,null,"가상 인도자","R1","D1","여","19","가상동","가상 장소","웹 메모","가상 주제",null,"가상 약속",null,"","0000",
                caller==null ? List.of() : List.of(new RoundEntry("1","1차",null,caller)),1,false,"2026-12-15T00:00:00Z","2026-12-15T00:00:00Z",null,"원본 메모");
    }
    private static SheetAdvancedFilter rules(String mode, String conditions) { return SheetAdvancedFilter.parse("{\"mode\":\""+mode+"\",\"conditions\":["+conditions+"]}"); }
    private static String condition(String key, String op, String value) { return "{\"key\":\""+key+"\",\"operator\":\""+op+"\",\"value\":\""+value+"\"}"; }

    @BeforeAll static void mapper() throws Exception {
        for (String resource : List.of("mapper/module/RecordsMapper.xml","mapper/module/AnalyticsMapper.xml","mapper/callingsheet/CallingSheetMapper.xml"))
            try (InputStream in=SheetAdvancedFilterTest.class.getClassLoader().getResourceAsStream(resource)) {
                new XMLMapperBuilder(in,CONFIG,resource,CONFIG.getSqlFragments()).parse();
            }
    }

    @Test void allAndAnyRulesNeverEscapeScopeBaseFiltersOrValueSelection() {
        var row=row(1,"가상 하나","2026-12-15","가상 담당");
        String name=condition("targetName","contains","하나"), result=condition("callResult","is","거절");
        var any=query().withAdvanced(rules("or",name+","+result),List.of());
        assertThat(SheetMatcher.matches(row,any,ALL)).isTrue();
        assertThat(SheetMatcher.matches(row,query().withAdvanced(rules("and",name+","+result),List.of()),ALL)).isFalse();
        assertThat(SheetMatcher.matches(row,any,new ScopeSpec(false,Set.of(new DistrictKey("R1","D2"))))).isFalse();
        assertThat(SheetMatcher.matches(row,any.withColumns(List.of(new SheetColumnFilter("targetName",null,List.of("다른 대상"),false))),ALL)).isFalse();
        assertThat(SheetMatcher.matches(row,any.withNames("다른 대상",null),ALL)).isFalse();
        assertThat(SheetMatcher.matches(row,any.withPage(20,10),ALL)).isTrue();
    }

    @Test void roundRulesUseOnlyAssignmentNameWhileNotesIncludeDisplayedSourceAndWebText() {
        var row=row(1,"가상","2026-12-15","가상 담당");
        assertThat(rules("and",condition("round-1","contains","담당")).matches(row)).isTrue();
        assertThat(rules("and",condition("round-1","contains","부재")).matches(row)).isFalse();
        assertThat(rules("and",condition("round-2","empty","")).matches(row)).isTrue();
        assertThat(rules("and",condition("notes","contains","원본")).matches(row)).isTrue();
        assertThat(rules("and",condition("notes","contains","웹 메모")).matches(row)).isTrue();
        var legacy = row.with(Map.of(SheetField.NOTES, "웹\r\n메모\n두줄"), null, false, null, false, null, 2, null);
        assertThat(rules("and",condition("notes","is","원본 메모  웹  메모  두줄")).matches(legacy)).isTrue();
        var search = new SheetQuery("메모  웹  메모",null,null,null,null,null,null,null,null,null,null,null,null,null,false,"foundDate",true,0,25);
        assertThat(SheetMatcher.matches(legacy,search,ALL)).isTrue();
        assertThat(rules("and",condition("manpikInfo","startsWith","가상")).matches(row)).isTrue();
    }

    @Test void dateRulesAreInclusiveAndNeverTreatMissingDatesAsOldDates() {
        var row=row(1,"가상","2026-12-15",null);
        var range=rules("and","{\"key\":\"foundDate\",\"operator\":\"between\",\"value\":\"2026-12-15\",\"valueTo\":\"2026-12-16\"}");
        assertThat(range.matches(row)).isTrue();
        assertThat(rules("and",condition("foundDate","onOrBefore","2026-12-15")).matches(row)).isTrue();
        assertThat(rules("and",condition("foundDate","before","2026-12-15")).matches(row)).isFalse();
        assertThat(rules("and",condition("manpikConfirmedAt","before","2026-12-15")).matches(row)).isFalse();
        assertThat(rules("and",condition("manpikConfirmedAt","empty","")).matches(row)).isTrue();
        assertThat(rules("and",condition("callStatus","is","0차")).conditions().getFirst().value()).isEqualTo("NEW");
    }

    @Test void literalsAndCaseInsensitiveTextDoNotBecomeSqlPatterns() {
        var filter=rules("and",condition("targetName","contains","Ab%_!"));
        assertThat(filter.matches(row(1,"name AB%_! test","2026-12-15",null))).isTrue();
        assertThat(filter.matches(row(1,"name ABother test","2026-12-15",null))).isFalse();
        assertThat(filter.conditions().getFirst().sql().get("pattern")).isEqualTo("%Ab!%!_!!%");
        assertThat(filter.toString()).doesNotContain("Ab%_!");
    }

    @Test void malformedUnknownOversizedAndSensitivePhoneRulesAreRejected() {
        for(String raw:List.of("[]", "{\"mode\":\"xor\",\"conditions\":[]}",
                "{\"mode\":\"and\",\"conditions\":[],\"scope\":\"ALL\"}",
                "{\"mode\":\"and\",\"conditions\":["+condition("unknown","is","x")+"]}",
                "{\"mode\":\"and\",\"conditions\":["+condition("targetName","before","2026-12-15")+"]}",
                "{\"mode\":\"and\",\"conditions\":["+condition("foundDate","before","2026-02-30")+"]}",
                "{\"mode\":\"and\",\"conditions\":["+condition("phone","contains","01000000000")+"]}",
                "{\"mode\":\"and\",\"conditions\":["+String.join(",",java.util.Collections.nCopies(21,condition("targetName","contains","x")))+"]}"))
            assertThatThrownBy(()->SheetAdvancedFilter.parse(raw)).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->rules("and","{\"key\":\"foundDate\",\"operator\":\"between\",\"value\":\"2026-12-16\",\"valueTo\":\"2026-12-15\"}")).isInstanceOf(ApiException.class);
    }

    @Test void multiSortKeepsSecondaryKeysAheadOfStableRowId() {
        var sorts=SheetSort.parse("[{\"key\":\"targetName\",\"dir\":\"asc\"},{\"key\":\"foundDate\",\"dir\":\"desc\"}]");
        var q=query().withAdvanced(SheetAdvancedFilter.NONE,sorts);
        assertThat(List.of(row(3,"같은 이름","2026-12-14",null),row(1,"같은 이름","2026-12-15",null),row(2,"같은 이름","2026-12-15",null))
                .stream().sorted(SheetMatcher.comparator(q)).map(SheetRow::id)).containsExactly(2L,1L,3L);
        assertThat(q.withColumns(List.of()).withNames(null,null).withNotion(true).withPage(10,10).sortBy()).isEqualTo(sorts);
        for(String raw:List.of("{}","[{\"key\":\"targetName; DROP\",\"dir\":\"asc\"}]","[{\"key\":\"id\",\"dir\":\"up\"}]",
                "[{\"key\":\"id\",\"dir\":\"asc\"},{\"key\":\"id\",\"dir\":\"desc\"}]"))
            assertThatThrownBy(()->SheetSort.parse(raw)).isInstanceOf(ApiException.class);
    }

    @Test void memoryPaginationCountsStatsAndExportShareTheSameRuleGroup() {
        var repo=new MemoryCallingSheetRepository(mock(com.smoa.records.RecordRepository.class));
        var stamp=new com.smoa.audit.AuditStamp("fixture","가상","127.0.0.1",java.time.LocalDateTime.parse("2026-12-15T00:00:00"));
        for(String name:List.of("하나","둘","하나 더")) repo.insert(new CallingSheetRepository.NewSheet(Map.of(SheetField.TARGET_NAME,name),List.of()),id->CallingSheetRepository.Secrets.NONE,stamp);
        var q=query().withAdvanced(rules("and",condition("targetName","contains","하나")),List.of(new SheetSort("targetName",false))).withPage(0,1);
        assertThat(repo.search(q,ALL).total()).isEqualTo(2);
        assertThat(repo.search(q,ALL).rows()).hasSize(1);
        assertThat(repo.stats(q,ALL).total()).isEqualTo(2);
        assertThat(repo.findAll(q,ALL,200)).extracting(SheetRow::targetName).containsExactly("하나","하나 더");
        assertThat(repo.columnValues(q,ALL,SheetColumnFilter.column("targetName"),null,201)).hasSize(2);
    }

    @Test void serviceParserRetainsAdvancedRulesForPagedAndUnpagedCalls() {
        var grant=new AccessGrant(new Account("fixture","fixture","가상","pkg","unused",true,1),"pkg","가상",true,false,
                Map.of("callingSheet",new ActionPermission(true,true,false,true)),Map.of(),DataScope.all());
        var unit=new UnitOfWork(){public <T>T execute(java.util.function.Supplier<T> action){return action.get();}};
        var service=new CallingSheetService(mock(CallingSheetRepository.class),new MemoryReferenceRepository(),mock(AccountRepository.class),mock(ContactVault.class),unit);
        var params=Map.of("rules","{\"mode\":\"or\",\"conditions\":["+condition("targetName","contains","가상")+"]}","sortBy","[{\"key\":\"id\",\"dir\":\"asc\"}]");
        assertThat(service.parseQuery(grant,params,true).rules()).isEqualTo(service.parseQuery(grant,params,false).rules());
        assertThat(service.parseQuery(grant,params,true).sortBy()).containsExactly(new SheetSort("id",false));
    }

    @Test void sqlBindsAllRulesInsideScopeForListStatsValuesAndCount() {
        var advanced=rules("or",condition("round-1","contains","가상%_!")+","+condition("callResult","is","부재")
                +","+condition("notes","is","메모  내용"));
        var params=new HashMap<String,Object>();
        params.put("scopeUnassigned",false);params.put("districts",List.of(Map.of("regionCode","R1","districtCode","D1")));
        params.put("offset",0);params.put("limit",25);params.put("column",SheetColumnFilter.column("round-1").sql());
        params.put("f",Map.of("notion",true,"rules",advanced.sql(),"sortBy",List.of(new SheetSort("district",false).sql(),new SheetSort("foundDate",true).sql())));
        for(String name:List.of("selectSheets","countSheets","selectStatsSummary","selectStatsByStatus","selectStatsByDistrict","selectStatsByResult","selectColumnValues")) {
            BoundSql bound=CONFIG.getMappedStatement(CallingSheetMapper.class.getName()+"."+name).getBoundSql(params);
            String sql=bound.getSql().replaceAll("\\s+"," ");
            assertThat(sql).as(name).contains("OR (S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?)","AND (", "SELECT R.CALL_USER_NAME", "LOWER(?)", " OR (", "A.CALL_RESULT_RAW")
                    .contains("CONCAT_WS(SPACE(2)", "CHAR(13,10), SPACE(2)")
                    .doesNotContain("가상", "부재", "메모  내용");
        }
        String ordered=CONFIG.getMappedStatement(CallingSheetMapper.class.getName()+".selectSheets").getBoundSql(params).getSql().replaceAll("\\s+"," ");
        assertThat(ordered).contains("LEFT JOIN PERSON_MSTR IP ON IP.PERSON_ID=S.PERSON_ID",
                "IE.EMPL_ID=COALESCE(IP.EMPL_ID,S.EMPL_ID)", "IP.EMPL_ID=S.EMPL_ID",
                "BETWEEN iv.EFF_DATE_FROM AND iv.EFF_DATE_TO", "IE.ORG_MSTR_CODE=? AND IE.ORG_CODE=?",
                "S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?", "AS securityDistrictCode", "_notionEdits.values.regionCode", "ELSE COALESCE(IE.ORG_MSTR_CODE,S.ORG_MSTR_CODE) END) ASC",
                "_notionEdits.values.districtCode", "ELSE COALESCE(IE.ORG_CODE,S.ORG_CODE) END) ASC , S.FIND_DATE DESC , S.SHEET_ID DESC");
    }
}
