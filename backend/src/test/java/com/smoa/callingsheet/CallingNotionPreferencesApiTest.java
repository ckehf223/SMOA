package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.callingsheet.memory.MemoryNotionPreferenceRepository;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;

class CallingNotionPreferencesApiTest extends ApiTestBase {
    private static final String BASE="/api/programs/callingSheetNotion/notion";
    @Autowired private MemoryNotionPreferenceRepository preferences;
    @BeforeEach void clearPreferences(){preferences.clear();}

    @Test void editorsShareOrderAcrossMenusAndAccountsWithoutEditingViewContents() throws Exception {
        var admin = loggedInAdmin();
        var shared = admin.json(admin.put(BASE+"/views", Map.of("revision","default","views",
                List.of(view("custom-one","가상 보기")))).andExpect(status().isOk()));
        var writer = loggedIn(createAccount(createPackage("시트 편집",perms("callingSheetNotion",full()),org("R1","D1"))));
        var other = loggedIn(createAccount(createPackage("배분 편집",perms("callingAssign",full()),org("R1","D1"))));
        var reader = loggedIn(createAccount(createPackage("두 화면 조회",
                perms("callingSheetNotion",ro(),"callingAssign",ro()),org("R1","D1"))));
        String sheet = BASE+"/view-order", assign = "/api/programs/callingAssign/notion/view-order";
        var keys = List.of("custom-one","all","round-1","district-R1\u001fD1","recall-R1\u001fD1","manpik","new","unassigned");
        var body = Map.of("revision","default","keys",keys);
        writer.put(sheet,Map.of("revision","default","keys",List.of("all","custom-old"))).andExpect(status().isConflict());
        writer.put(sheet,Map.of("revision","default","keys",List.of("all","new"))).andExpect(status().isConflict());
        var first = writer.json(writer.put(sheet,body).andExpect(status().isOk()));
        assertThat(reader.json(reader.get(assign).andExpect(status().isOk()))).isEqualTo(first);
        assertThat(other.json(other.get(assign).andExpect(status().isOk()))).isEqualTo(first);
        assertThat(first.path("keys").get(3).asText()).isEqualTo(keys.get(3));
        reader.put(assign,body).andExpect(status().isForbidden());
        reader.put(sheet,body).andExpect(status().isForbidden());
        other.put(sheet,body).andExpect(status().isForbidden());
        writer.get(assign).andExpect(status().isForbidden());
        client().get(sheet).andExpect(status().isUnauthorized());
        reader.put(BASE+"/views",Map.of("revision",shared.path("revision").asText(),"views",List.of())).andExpect(status().isForbidden());
        assertThat(admin.json(admin.get(BASE+"/views").andExpect(status().isOk()))).isEqualTo(shared);
        other.put(assign,Map.of("revision","default","keys",List.of())).andExpect(status().isConflict());
        other.put(assign,Map.of("revision",first.path("revision").asText(),"keys",List.of())).andExpect(status().isOk());
        reader.get(sheet).andExpect(status().isOk()).andExpect(jsonPath("$.keys").isEmpty());
        writer.get(sheet).andExpect(jsonPath("$.keys").isEmpty());
    }

    @Test void editingVisibleTabsDoesNotExposeOrDiscardOtherDistricts() throws Exception {
        var admin = loggedInAdmin();
        var editor = loggedIn(createAccount(createPackage("배분 구역 편집",perms("callingAssign",full()),org("R1","D1"))));
        String sheet = BASE+"/view-order", assign = "/api/programs/callingAssign/notion/view-order";
        String local = "district-R1\u001fD1", hidden = "district-R2\u001fD1";
        admin.put(sheet,Map.of("revision","default","keys",List.of("all",hidden,local))).andExpect(status().isOk());
        var order = editor.json(editor.get(assign).andExpect(status().isOk()));
        assertThat(order.path("keys").size()).isEqualTo(2);
        assertThat(order.path("keys").get(1).asText()).isEqualTo(local);
        String revision = order.path("revision").asText();
        editor.put(assign,Map.of("revision",revision,"keys",List.of(hidden,"all"))).andExpect(status().isBadRequest());
        editor.put(assign,Map.of("revision",revision,"keys",List.of(local,"all"))).andExpect(status().isOk());
        var after = admin.json(admin.get(sheet).andExpect(status().isOk())).path("keys");
        assertThat(after.get(0).asText()).isEqualTo(local);
        assertThat(after.get(1).asText()).isEqualTo(hidden);
        assertThat(after.get(2).asText()).isEqualTo("all");
    }

    @Test void invalidOrderAndAttemptsToSetAnotherAccountAreRejected() throws Exception {
        var writer = loggedInAdmin();
        String route = BASE+"/view-order";
        for (Object keys : List.of("all",List.of(1),List.of("all","all"),List.of("district-D1"),List.of("round-7"),
                List.of("custom-"),List.of("permissions"),List.of(Map.of("key","all")))) {
            writer.put(route,Map.of("revision","default","keys",keys)).andExpect(status().isBadRequest());
        }
        writer.put(route,Map.of("revision","default","keys",List.of("all"),"accountId","OTHER")).andExpect(status().isBadRequest());
        writer.get(route).andExpect(jsonPath("$.revision").value("default")).andExpect(jsonPath("$.keys").isEmpty());
    }

    @Test void sharedColorsAreEditableByMenuReadersAndIndependentOfCodesViewsAndRows() throws Exception {
        var reader=loggedIn(createAccount(createPackage("시트 색상",perms("callingSheetNotion",ro()),org("R1","D1"))));
        var assign=loggedIn(createAccount(createPackage("배분 색상",perms("callingAssign",ro()),org("R2","D1"))));
        var mine=loggedIn(createAccount(createPackage("내 색상",perms("callingDistribute",ro()),org("R2","D1"))));
        String sheet="/api/programs/callingSheetNotion", team="/api/programs/callingAssign", personal="/api/programs/callingDistribute";
        var blue=Map.of("value","부재","previous","default","color","blue");
        reader.get(sheet+"/options").andExpect(status().isOk()).andExpect(jsonPath("$.resultColors").isEmpty());
        reader.put(BASE+"/result-colors",blue).andExpect(status().isOk()).andExpect(jsonPath("$.부재").value("blue"));
        assign.get(team+"/options").andExpect(status().isOk()).andExpect(jsonPath("$.resultColors.부재").value("blue"));
        assign.put(team+"/notion/result-colors",Map.of("value","거절","previous","default","color","brown"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.부재").value("blue"));
        mine.get(personal+"/options").andExpect(status().isOk()).andExpect(jsonPath("$.resultColors.거절").value("brown"));
        mine.put(personal+"/result-colors",Map.of("value","부재","previous","default","color","pink")).andExpect(status().isConflict());
        mine.put(personal+"/result-colors",Map.of("value","부재","previous","blue","color","default"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.부재").doesNotExist()).andExpect(jsonPath("$.거절").value("brown"));
        reader.get(BASE+"/result-options").andExpect(jsonPath("$.resultColors.거절").value("brown"))
                .andExpect(jsonPath("$.options[0]").value("부재")).andExpect(jsonPath("$.writable").value(false));
        reader.put(BASE+"/views",blue).andExpect(status().isForbidden());
        reader.put(BASE+"/result-options",blue).andExpect(status().isForbidden());
        reader.put(sheet+"/items/1",blue).andExpect(status().isForbidden());
        reader.put(team+"/notion/result-colors",blue).andExpect(status().isForbidden());
        mine.put(BASE+"/result-colors",blue).andExpect(status().isForbidden());
        var anonymous = client();
        anonymous.put(BASE+"/result-colors",blue).andExpect(status().isForbidden());
        anonymous.refreshCsrf();
        anonymous.put(BASE+"/result-colors",blue).andExpect(status().isUnauthorized());
    }

    @Test void colorsOnlyAcceptKnownResultLabelsAndPaletteTokens() throws Exception {
        var user=loggedInAdmin();
        for(var invalid:List.of(Map.of("value","없는 결과","previous","default","color","red"),
                Map.of("value","거절","previous","default","color","#000000"),
                Map.of("value","부재","previous","default","color","green","views","bad"),
                Map.of("value","부재","color","green"))) {
            user.put(BASE+"/result-colors",invalid).andExpect(status().isBadRequest());
        }
        user.get(BASE+"/result-options").andExpect(jsonPath("$.resultColors").isEmpty());
    }

    @Test void viewsAndOptionsAreSharedAcrossAccountsWithoutChangingBusinessRows() throws Exception {
        var writer=loggedIn(createAccount(createPackage("공용 편집",perms("callingSheetNotion",full()),org("R1","D1"))));
        var reader=loggedIn(createAccount(createPackage("공용 조회",perms("callingSheetNotion",ro()),org("R2","D1"))));
        var admin=loggedInAdmin();
        var sheet=admin.json(admin.post("/api/programs/callingSheet/items",Map.of("targetName","가상 공용 설정 보존",
                "regionCode","R1","districtCode","D1","callResult","부재")).andExpect(status().isCreated()));
        var saved=writer.json(writer.put(BASE+"/views",Map.of("revision","default","views",List.of(view("custom-shared","가상 공용 보기"))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.writable").value(true)));
        reader.get(BASE+"/views").andExpect(status().isOk()).andExpect(jsonPath("$.views[0].label").value("가상 공용 보기"))
                .andExpect(jsonPath("$.revision").value(saved.path("revision").asText())).andExpect(jsonPath("$.writable").value(false));
        // A shared view is a filter recipe; its stored R1 key never grants R1 records to R2 readers.
        reader.get("/api/programs/callingSheetNotion/items?regionCode=R1&districtCode=D1").andExpect(status().isOk()).andExpect(jsonPath("$.total").value(0));
        var defaults=writer.json(writer.get(BASE+"/result-options").andExpect(status().isOk()));
        var options=new java.util.ArrayList<String>();defaults.path("options").forEach(n->options.add(n.asText()));options.add("가상 새 옵션");
        writer.put(BASE+"/result-options",Map.of("revision",defaults.path("revision").asText(),"options",options)).andExpect(status().isForbidden());
        var fromOther=reader.json(reader.get(BASE+"/result-options").andExpect(status().isOk()));
        assertThat(fromOther.path("options")).isEqualTo(defaults.path("options"));
        assertThat(fromOther.path("options").toString()).isEqualTo("[\"부재\",\"거절\",\"차단\",\"환비\",\"거비\",\"인비\",\"재콜링 요청\",\"차후 재콜링\",\"문자티엠\",\"구역자체콜링\",\"개인콜링\",\"기타\",\"만픽\"]");
        assertThat(fromOther.path("writable").asBoolean()).isFalse();
        admin.get("/api/programs/callingSheet/items/"+sheet.path("id").asText()).andExpect(status().isOk())
                .andExpect(jsonPath("$.rowVersion").value(sheet.path("rowVersion").asLong())).andExpect(jsonPath("$.callResult").value("부재"));
        admin.get("/api/programs/callingManage/page?search=가상 공용 설정 보존").andExpect(status().isOk()).andExpect(jsonPath("$.total").value(0));
    }

    @Test void readOnlyAndUnrelatedAccountsCannotChangeSharedConfiguration() throws Exception {
        var reader=loggedIn(createAccount(createPackage("공용 읽기",perms("callingSheetNotion",ro()),org("R1","D1"))));
        var sourceOnly=loggedIn(createAccount(createPackage("기존 시트만",perms("callingSheet",full()),org("R1","D1"))));
        var unrelated=loggedIn(createAccount(createPackage("다른 메뉴",perms("people",ro()),org("R1","D1"))));
        reader.get(BASE+"/views").andExpect(status().isOk()).andExpect(jsonPath("$.views").isEmpty());
        for(String route:List.of("views","result-options")) {
            reader.put(BASE+"/"+route,Map.of("revision","default",route.equals("views")?"views":"options",List.of())).andExpect(status().isForbidden());
            sourceOnly.get(BASE+"/"+route).andExpect(status().isForbidden());
            sourceOnly.put(BASE+"/"+route,Map.of("revision","default",route.equals("views")?"views":"options",List.of())).andExpect(status().isForbidden());
            unrelated.get(BASE+"/"+route).andExpect(status().isForbidden());
            client().get(BASE+"/"+route).andExpect(status().isUnauthorized());
        }
    }

    @Test void revisionsRejectLostUpdatesAndResourcesAreIndependent() throws Exception {
        var writer=loggedInAdmin();
        var first=writer.json(writer.put(BASE+"/views",Map.of("revision","default","views",List.of(view("custom-one","가상 첫 보기")))).andExpect(status().isOk()));
        writer.put(BASE+"/views",Map.of("revision","default","views",List.of())).andExpect(status().isConflict());
        writer.put(BASE+"/result-options",Map.of("revision","default","options",List.of(" 부재 ","부재","가상 옵션"))).andExpect(status().isForbidden());
        writer.put(BASE+"/views",Map.of("revision",first.path("revision").asText(),"views",List.of())).andExpect(status().isOk())
                .andExpect(jsonPath("$.views").isEmpty());
        writer.get(BASE+"/result-options").andExpect(jsonPath("$.options[1]").value("거절"));
    }

    @Test void malformedOrPermissionBearingPayloadIsRejectedAtomically() throws Exception {
        var writer=loggedInAdmin();
        var invalidView=new LinkedHashMap<String,Object>(view("custom-invalid","가상 잘못된 보기"));invalidView.put("permissions",Map.of("write",true));
        writer.put(BASE+"/views",Map.of("revision","default","views",List.of(invalidView))).andExpect(status().isBadRequest());
        var withGrant=new LinkedHashMap<String,Object>(view("custom-invalid","가상 권한 혼입"));
        withGrant.put("saved",Map.of("query",Map.of("scope","ALL"),"columns",Map.of(),"member",Map.of("id","1","name","가상")));
        writer.put(BASE+"/views",Map.of("revision","default","views",List.of(withGrant))).andExpect(status().isBadRequest());
        for(Object options:List.of(List.of(""),List.of("가".repeat(101)),List.of("가상 연락 010-0000-0000"),"not-an-array"))
            writer.put(BASE+"/result-options",Map.of("revision","default","options",options)).andExpect(status().isForbidden());
        writer.put(BASE+"/views",Map.of("revision","default","views",List.of(view("custom-good","가상 정상 보기")),"libraryId","OTHER"))
                .andExpect(status().isBadRequest());
        writer.get(BASE+"/views").andExpect(jsonPath("$.revision").value("default")).andExpect(jsonPath("$.views").isEmpty());
        writer.get(BASE+"/result-options").andExpect(jsonPath("$.writable").value(false));
    }

    @Test void advancedRulesAndSortsAreValidatedBeforeSaving() throws Exception {
        var writer=loggedInAdmin();
        var saved=new LinkedHashMap<String,Object>(view("custom-rules","가상 복합 조건"));
        var query=new LinkedHashMap<String,Object>();
        query.put("rules","{\"mode\":\"or\",\"conditions\":[{\"key\":\"round-1\",\"operator\":\"contains\",\"value\":\"가상\"}]}");
        query.put("sortBy","[{\"key\":\"foundDate\",\"dir\":\"desc\"}]");
        saved.put("saved",Map.of("query",query,"columns",Map.of(),"member",Map.of("id","M1","name","가상 담당자")));
        var accepted=writer.json(writer.put(BASE+"/views",Map.of("revision","default","views",List.of(saved))).andExpect(status().isOk()));
        query.put("rules","{\"mode\":\"or\",\"conditions\":[{\"key\":\"permissions\",\"operator\":\"is\",\"value\":\"ALL\"}]}");
        writer.put(BASE+"/views",Map.of("revision",accepted.path("revision").asText(),"views",List.of(saved))).andExpect(status().isBadRequest());
        writer.get(BASE+"/views").andExpect(jsonPath("$.revision").value(accepted.path("revision").asText()));
    }

    @Test void historyDisplayColumnIsSharedAndLegacyLayoutsRemainUnchanged() throws Exception {
        var writer=loggedInAdmin();
        var reader=loggedIn(createAccount(createPackage("이력 공용 조회",perms("callingSheetNotion",ro()),org("R2","D1"))));
        var legacy=view("custom-legacy","가상 기존 보기");
        var withHistory=new LinkedHashMap<String,Object>(view("custom-history","가상 이력 보기"));
        withHistory.put("columnLayout",List.of("targetName","callResult","history","round-1"));
        withHistory.put("columnLayoutVersion",2);
        var hiddenHistory=new LinkedHashMap<String,Object>(view("custom-hidden-history","가상 이력 숨김 보기"));
        hiddenHistory.put("columnLayoutVersion",2);
        var accepted=writer.json(writer.put(BASE+"/views",Map.of("revision","default","views",List.of(legacy,withHistory,hiddenHistory)))
                .andExpect(status().isOk()));
        var shared=reader.json(reader.get(BASE+"/views").andExpect(status().isOk()));
        assertThat(shared.path("views")).isEqualTo(accepted.path("views"));
        assertThat(shared.path("views").get(0).path("columnLayout"))
                .isEqualTo(TestClient.mapper().valueToTree(legacy.get("columnLayout")));
        assertThat(shared.path("views").get(0).has("columnLayoutVersion")).isFalse();
        assertThat(shared.path("views").get(1).path("columnLayout"))
                .isEqualTo(TestClient.mapper().valueToTree(withHistory.get("columnLayout")));
        assertThat(shared.path("views").get(1).path("columnLayoutVersion").asInt()).isEqualTo(2);
        assertThat(shared.path("views").get(2).path("columnLayout"))
                .isEqualTo(TestClient.mapper().valueToTree(hiddenHistory.get("columnLayout")));
        assertThat(shared.path("views").get(2).path("columnLayoutVersion").asInt()).isEqualTo(2);
    }

    @Test void layoutVersionOnlyAcceptsTheCurrentIntegerMarker() throws Exception {
        var writer=loggedInAdmin();
        for(Object marker:new Object[]{null,1,3,"2",2.0,true,4294967298L}) {
            var invalidView=new LinkedHashMap<String,Object>(view("custom-version","가상 레이아웃 버전"));
            invalidView.put("columnLayoutVersion",marker);
            writer.put(BASE+"/views",Map.of("revision","default","views",List.of(invalidView))).andExpect(status().isBadRequest());
        }
        writer.get(BASE+"/views").andExpect(jsonPath("$.revision").value("default")).andExpect(jsonPath("$.views").isEmpty());
    }

    @Test void historyRemainsInvalidAsAFilterOrSortAndRejectedSavesKeepPublishedViews() throws Exception {
        var writer=loggedInAdmin();
        var withHistory=new LinkedHashMap<String,Object>(view("custom-history","가상 표시 전용 이력"));
        withHistory.put("columnLayout",List.of("targetName","callResult","history"));
        var accepted=writer.json(writer.put(BASE+"/views",Map.of("revision","default","views",List.of(withHistory)))
                .andExpect(status().isOk()));
        String revision=accepted.path("revision").asText();
        String sortBy=TestClient.mapper().writeValueAsString(List.of(Map.of("key","history","dir","asc")));
        String rules=TestClient.mapper().writeValueAsString(Map.of("mode","and","conditions",
                List.of(Map.of("key","history","operator","notEmpty"))));
        for(var query:List.of(Map.of("history","any"),Map.of("sort","history"),Map.of("sortBy",sortBy),Map.of("rules",rules))) {
            var invalidView=new LinkedHashMap<String,Object>(withHistory);
            invalidView.put("saved",Map.of("query",query,"columns",Map.of()));
            writer.put(BASE+"/views",Map.of("revision",revision,"views",List.of(invalidView))).andExpect(status().isBadRequest());
        }
        var invalidView=new LinkedHashMap<String,Object>(withHistory);
        invalidView.put("saved",Map.of("query",Map.of(),"columns",Map.of("history",Map.of("values",List.of(""),"exclude",false))));
        writer.put(BASE+"/views",Map.of("revision",revision,"views",List.of(invalidView))).andExpect(status().isBadRequest());
        var stillPublished=writer.json(writer.get(BASE+"/views").andExpect(status().isOk()));
        assertThat(stillPublished.path("revision").asText()).isEqualTo(revision);
        assertThat(stillPublished.path("views")).isEqualTo(accepted.path("views"));
    }

    @Test void sharedFiltersCannotPersistRawPhonesInAnyTextChoiceOrAdvancedCondition() throws Exception {
        var writer=loggedInAdmin();String phone="010-0000-0000";
        for(String key:List.of("callResult","residence","round-1","phone")) {
            var view=new LinkedHashMap<String,Object>(view("custom-phone","가상 공용 번호 보호"));
            view.put("saved",Map.of("query",Map.of(),"columns",Map.of(key,Map.of("values",List.of(phone),"exclude",false))));
            var response=writer.put(BASE+"/views",Map.of("revision","default","views",List.of(view))).andExpect(status().isBadRequest());
            assertThat(response.andReturn().getResponse().getContentAsString()).doesNotContain(phone);
        }
        for(String key:List.of("notes","manpikInfo","residence","round-1")) {
            var view=new LinkedHashMap<String,Object>(view("custom-phone","가상 공용 조건 보호"));
            String rule=TestClient.mapper().writeValueAsString(Map.of("mode","and","conditions",List.of(Map.of("key",key,"operator","contains","value",phone))));
            view.put("saved",Map.of("query",Map.of("rules",rule),"columns",Map.of()));
            writer.put(BASE+"/views",Map.of("revision","default","views",List.of(view))).andExpect(status().isBadRequest());
        }
        assertThat(preferences.read(CallingNotionPreferencesService.VIEWS)).isNull();
    }

    private static Map<String,Object> view(String key,String label) {
        var saved=new LinkedHashMap<String,Object>();saved.put("query",Map.of("district","R1\u001fD1","sort","foundDate","dir","desc","trash",false));
        saved.put("columns",Map.of("round-1",Map.of("exclude",true,"values",List.of(""))));saved.put("member",null);
        return Map.of("key",key,"label",label,"custom",true,"saved",saved,"columnLayout",List.of("targetName","callResult","round-1"));
    }
}
