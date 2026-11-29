package com.smoa.dailyevangelism;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;
import static org.assertj.core.api.Assertions.*;

class TargetEditorServiceTest {
    private final DistrictKey district = new DistrictKey("R1","D1");
    private final MemoryDailyEvangelismRepository repository = new MemoryDailyEvangelismRepository();
    private final DailyEvangelismService daily;
    private final TargetEditorService editor;
    private final AccessGrant writer = grant(true,district);

    TargetEditorServiceTest() {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("local-memory");
        var reference = new MemoryReferenceRepository();
        daily = new DailyEvangelismService(repository,reference,new ScopeEnforcer(reference));
        var vault = new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),environment);
        editor = new TargetEditorService(daily,repository,vault);
    }

    private AccessGrant grant(boolean write, DistrictKey key) {
        var user = new Account("actor","test","가상 계정","pkg","hash",true,1);
        var permission = new ActionPermission(true,true,write,false);
        return new AccessGrant(user,"pkg","테스트",true,false,Map.of("people",permission,"dailyEvangelism",permission),
                Map.of(),DataScope.org(List.of(key)));
    }

    @Test
    void 일보에서_만든_대상자를_관리에서_같은_정보로_편집하고_명단에서_연락처를_숨긴다() {
        var fields = new HashMap<>(Map.of("date","2026-11-28","regionCode","R1","districtCode","D1",
                "employeeId","101","name","가상 대상","stageCode","CB","findDate","2026-11-24",
                "phone","010-0000-1234","foundTime","12:35","age","20000101"));
        fields.put("manpikDate","2026-11-27");
        long id = Long.parseLong(editor.save(writer,"dailyEvangelism",null,fields));
        var form = editor.read(writer,"people","R1","D1",id);
        assertThat(form).containsEntry("phone","010-0000-1234").containsEntry("foundTime","12:35")
                .containsEntry("manpikDate","2026-11-27").containsEntry("age","20000101").containsEntry("className","1B")
                .doesNotContainKeys("intakePhone","phoneEnc","legacyPhone","migKey");
        assertThat(repository.targetForm(district,id).get("phoneEnc")).isNotEqualTo("010-0000-1234");
        assertThat(daily.context(writer,"2026-11-28","R1","D1").targets().toString()).doesNotContain("010-0000-1234");
        fields.put("revision",form.get("revision").toString());
        fields.remove("phone");
        fields.put("name","수정 대상"); fields.put("stageCode","MP");
        editor.save(writer,"people",id,fields);
        assertThat(editor.read(writer,"dailyEvangelism","R1","D1",id)).containsEntry("name","수정 대상")
                .containsEntry("stageCode","MP").containsEntry("phone","010-0000-1234");
        assertThatThrownBy(() -> editor.save(writer,"people",id,fields)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("TARGET_CHANGED");
        assertThatThrownBy(() -> editor.read(grant(false,district),"people","R1","D1",id)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("TARGET_EDIT_DENIED");
        assertThatThrownBy(() -> editor.read(writer,"people","R2","D1",id)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> editor.read(grant(true,new DistrictKey("R2","D1")),"people","R2","D1",id))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("NOT_FOUND");
    }
}
