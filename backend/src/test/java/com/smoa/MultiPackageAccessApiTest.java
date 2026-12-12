package com.smoa;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import java.io.ByteArrayInputStream;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import com.smoa.account.Account;
import com.smoa.permission.DataScope;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;

class MultiPackageAccessApiTest extends ApiTestBase {
    private Account combined(String first, String... additional) {
        var pkg = packages.findById(first).orElseThrow();
        var account = createAccount(pkg);
        var ids = new java.util.ArrayList<String>(); ids.add(first); ids.addAll(List.of(additional));
        account = account.withPackageIds(ids); accounts.update(account); return account;
    }
    private String person(TestClient user, String name, String district) throws Exception {
        return user.json(user.post("/api/programs/people/items",Map.of("name",name,"regionCode","R1",
                "districtCode",district,"stageId","찾B")).andExpect(status().isCreated())).get("id").asText();
    }
    @Test void readAllDoesNotExpandWriteExportOrAnotherProgramsScope() throws Exception {
        enableProgramDuringTest("history");
        var readAll=createPackage("전체 조회",perms("people",ro()),DataScope.all());
        var writeOne=createPackage("1구역 저장",perms("people",full()),org("R1","D1"));
        var historyTwo=createPackage("2구역 이력",perms("history",ro()),org("R1","D2"));
        var user=loggedIn(combined(readAll.packageId(),writeOne.packageId(),historyTwo.packageId()));
        var admin=loggedInAdmin();
        person(user,"가상 허용","D1");
        String outside=person(admin,"가상 다른 구역","D2");
        user.get("/api/programs/people/items").andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2));
        user.post("/api/programs/people/items",Map.of("name","가상 거부","regionCode","R1","districtCode","D2","stageId","찾B"))
                .andExpect(status().isForbidden());
        user.put("/api/programs/people/items/"+outside,Map.of("name","범위 밖 수정","rowVersion",1))
                .andExpect(status().isNotFound());
        user.get("/api/programs/people/items/"+outside+"/edit-phone").andExpect(status().isNotFound());
        user.get("/api/auth/me").andExpect(status().isOk())
                .andExpect(jsonPath("$.packages.length()").value(3))
                .andExpect(jsonPath("$.permissions.people.write").value(true))
                .andExpect(jsonPath("$.actionScopes.people.read.type").value("ALL"))
                .andExpect(jsonPath("$.actionScopes.people.write.type").value("ORG"))
                .andExpect(jsonPath("$.actionScopes.people.write.districts[0].districtCode").value("D1"))
                .andExpect(jsonPath("$.actionScopes.history.read.districts[0].districtCode").value("D2"));
        var history=user.json(user.get("/api/programs/history/items").andExpect(status().isOk()));
        assertThat(history.findValuesAsText("districtCode")).isNotEmpty().containsOnly("D2");
        assertThat(history.findValuesAsText("personId")).containsOnly(outside);
        byte[] bytes=user.get("/api/programs/people/export/items.xlsx").andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();
        try(var workbook=new XSSFWorkbook(new ByteArrayInputStream(bytes))){
            var sheet=workbook.getSheetAt(0);assertThat(sheet.getLastRowNum()).isEqualTo(1);
            assertThat(sheet.getRow(1).getCell(1).getStringCellValue()).isEqualTo("가상 허용");
        }
    }
    @Test void disablingOrRemovingOnePackageChangesTheNextRequestAndKeepsOtherPackages() throws Exception {
        var readAll=createPackage("전체 읽기",perms("people",ro()),DataScope.all());
        var write=createPackage("1구역 쓰기",perms("people",rw()),org("R1","D1"));
        var account=combined(readAll.packageId(),write.packageId());var user=loggedIn(account);
        user.get("/api/auth/me").andExpect(jsonPath("$.permissions.people.write").value(true));
        packages.update(write.withActive(false));
        user.get("/api/auth/me").andExpect(jsonPath("$.permissions.people.write").value(false));
        user.get("/api/programs/people/items").andExpect(status().isOk());
        user.post("/api/programs/people/items",Map.of()).andExpect(status().isForbidden());
        packages.update(write.withActive(true));
        accounts.update(account.withPackageIds(List.of(write.packageId())));
        user.get("/api/auth/me").andExpect(jsonPath("$.packages.length()").value(1))
                .andExpect(jsonPath("$.actionScopes.people.read.type").value("ORG"))
                .andExpect(jsonPath("$.permissions.people.write").value(true));
        packages.delete(write.packageId());
        user.get("/api/auth/me").andExpect(jsonPath("$.permissions.people").doesNotExist());
        user.get("/api/programs/people/items").andExpect(status().isForbidden());
    }
    @Test void accountManagementAcceptsMultiplePackagesAndProtectsEveryAssignedPackage() throws Exception {
        var first=createPackage("첫 패키지",Map.of(),org());var second=createPackage("둘째 패키지",Map.of(),org());
        var admin=loggedInAdmin();String username="multi"+UUID.randomUUID().toString().substring(0,8);
        var made=admin.json(admin.post("/api/admin/accounts",Map.of("username",username,"displayName","가상 복수",
                "packageIds",List.of(first.packageId(),second.packageId(),first.packageId()))).andExpect(status().isCreated())
                .andExpect(jsonPath("$.packageIds.length()").value(2)).andExpect(jsonPath("$.packageId").value(first.packageId())));
        String id=made.get("id").asText();
        assertThat(accounts.countByPackageId(second.packageId())).isEqualTo(1);
        admin.delete("/api/admin/packages/"+second.packageId()).andExpect(status().isConflict());
        admin.patch("/api/admin/accounts/"+id,Map.of("packageIds",List.of())).andExpect(status().isBadRequest());
        admin.patch("/api/admin/accounts/"+id,Map.of("packageId",first.packageId(),"packageIds",List.of(second.packageId())))
                .andExpect(status().isBadRequest());
        admin.patch("/api/admin/accounts/"+id,Map.of("packageIds",List.of(second.packageId())))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packageId").value(second.packageId()));
        assertThat(accounts.countByPackageId(first.packageId())).isZero();
        admin.delete("/api/admin/accounts/"+id).andExpect(status().isNoContent());
        assertThat(accounts.countByPackageId(second.packageId())).isZero();
    }
}
