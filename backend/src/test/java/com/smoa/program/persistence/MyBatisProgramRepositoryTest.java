package com.smoa.program.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.smoa.access.AccessService;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.config.SmoaProperties;
import com.smoa.module.ModuleRegistry;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.PackageRepository;
import com.smoa.permission.PermissionPackage;
import com.smoa.program.Program;
import com.smoa.program.ProgramAction;
import com.smoa.program.ProgramCategory;

class MyBatisProgramRepositoryTest {
    private static final String ID = "findingEfficiency";
    private static final String PAGE = "/pages/findingEfficiency.html";
    private static final SmoaProperties.SeedProgram SEED = new SmoaProperties.SeedProgram(ID, "찾기효율분석", "데이터현황",
            ProgramCategory.BUSINESS, List.of(ProgramAction.READ, ProgramAction.EXPORT), PAGE, "analytics", false, true, 45);

    private final ProgramMapper mapper = mock(ProgramMapper.class);
    private final MyBatisProgramRepository programs = new MyBatisProgramRepository(mapper, new ModuleRegistry(List.of()),
            new SmoaProperties(List.of(SEED), null, null, null, null));

    @Test
    void telegramMenuIsAvailableToSuperAdminsAlongsideExistingDefaultsWithoutDatabaseChanges() {
        var telegram = new SmoaProperties.SeedProgram("telegramSettings", "텔레그램 연동", "관리설정",
                ProgramCategory.ADMIN, List.of(ProgramAction.READ, ProgramAction.WRITE), "/pages/telegramSettings.html",
                "telegramSettings", true, true, 460);
        var catalog = new MyBatisProgramRepository(mapper, new ModuleRegistry(List.of()),
                new SmoaProperties(List.of(SEED, telegram), null, null, null, null));
        var program = catalog.findById(telegram.programId()).orElseThrow();
        assertThat(program.superAdminOnly()).isTrue();
        assertThat(catalog.findByPagePath(telegram.page())).contains(program);
        assertThat(catalog.findAll()).extracting(Program::programId).containsExactly(ID, telegram.programId());
        verify(mapper, never()).insertProgram(any());
        verify(mapper, never()).updateProgram(any());
    }

    @Test
    void defaultIsAvailableAtBothRoutesInCatalogOrderWithoutWritingAnyRow() {
        when(mapper.selectAllPrograms()).thenReturn(List.of(row("classData", "/pages/classData.html", 40),
                row("findingStats", "/pages/findingStats.html", 50)));
        var builtIn = programs.findById(ID).orElseThrow();
        assertThat(programs.findByPagePath(PAGE)).contains(builtIn);
        assertThat(programs.findAll()).extracting(Program::programId).containsExactly("classData", ID, "findingStats");
        assertThat(builtIn.actions()).containsExactlyInAnyOrder(ProgramAction.READ, ProgramAction.EXPORT);
        assertThat(programs.findById("missing")).isEmpty();
        assertThat(programs.findByPagePath("/pages/missing.html")).isEmpty();
        verify(mapper, never()).insertProgram(any());
        verify(mapper, never()).updateProgram(any());
    }

    @Test
    void storedInactiveProgramAndCustomPageTakePrecedenceOverTheDefault() {
        var stored = row(ID, "/pages/customFinding.html", 100);
        stored.active = false;
        when(mapper.selectProgramById(ID)).thenReturn(stored);
        when(mapper.selectProgramByPagePath(stored.pagePath)).thenReturn(stored);
        when(mapper.selectAllPrograms()).thenReturn(List.of(stored));
        var program = programs.findById(ID).orElseThrow();
        assertThat(program.active()).isFalse();
        assertThat(programs.findAll()).containsExactly(program);
        assertThat(programs.findByPagePath(stored.pagePath)).contains(program);
        assertThat(programs.findByPagePath(PAGE)).isEmpty();
    }

    @Test
    void storedPageOwnerSuppressesTheDefaultAndConflictingEdit() {
        var other = row("custom", "/pages/FindingEfficiency.html", 50);
        when(mapper.selectAllPrograms()).thenReturn(List.of(other));
        when(mapper.selectProgramByPagePath(PAGE)).thenReturn(other);
        assertThat(programs.findAll()).extracting(Program::programId).containsExactly("custom");
        assertThat(programs.findById(ID)).isEmpty();
        assertThat(programs.findByPagePath(PAGE).orElseThrow().programId()).isEqualTo("custom");
        var edit = new Program(ID, "다른 메뉴", "데이터현황", ProgramCategory.BUSINESS, PAGE, "analytics",
                java.util.Set.of(ProgramAction.READ), false, true, 43);
        assertThatThrownBy(() -> programs.update(edit)).isInstanceOfSatisfying(ApiException.class,
                error -> assertThat(error.code()).isEqualTo("MENU_PROGRAMS_CHANGED"));
        verify(mapper, never()).insertProgram(any());
    }

    @Test
    void firstAuthorizedEditPersistsItsPlacementThenOrdinaryUpdatesUseTheStoredRow() {
        var builtIn = programs.findById(ID).orElseThrow();
        var edited = new Program(ID, "가상 편집 메뉴", "실적", builtIn.category(), PAGE, builtIn.moduleId(), builtIn.actions(),
                false, false, 55);
        programs.update(edited);
        var inserted = ArgumentCaptor.forClass(ProgramRow.class);
        verify(mapper).insertProgram(inserted.capture());
        assertThat(inserted.getValue()).satisfies(row -> {
            assertThat(row.programId).isEqualTo(ID);
            assertThat(row.name).isEqualTo("가상 편집 메뉴");
            assertThat(row.groupName).isEqualTo("실적");
            assertThat(row.sortOrder).isEqualTo(55);
            assertThat(row.active).isFalse();
        });
        when(mapper.selectProgramById(ID)).thenReturn(inserted.getValue());
        when(mapper.updateProgram(any())).thenReturn(1);
        programs.update(edited.withActive(true));
        var updated = ArgumentCaptor.forClass(ProgramRow.class);
        verify(mapper).updateProgram(updated.capture());
        assertThat(updated.getValue().active).isTrue();
    }

    @Test
    void builtinUsesExistingPackagePermissionsAndRetainsTheAssignedDistrictScope() {
        var packages = mock(PackageRepository.class);
        var service = new AccessService(packages, programs);
        var district = new DistrictKey("R1", "D1");
        var account = new Account("fixture", "fixture", "가상", "pkg", "fake", true, 1);
        when(packages.findById("pkg")).thenReturn(Optional.of(new PermissionPackage("pkg", "가상 일반", true, false,
                Map.of(), DataScope.org(List.of(district)))));
        assertThat(service.resolve(account).can(ID, ProgramAction.READ)).isFalse();

        when(packages.findById("pkg")).thenReturn(Optional.of(new PermissionPackage("pkg", "가상 일반", true, false,
                Map.of(ID, new ActionPermission(true, true, false, false)), DataScope.org(List.of(district)))));
        var grant = service.resolve(account);
        assertThat(grant.can(ID, ProgramAction.READ)).isTrue();
        assertThat(grant.can(ID, ProgramAction.EXPORT)).isFalse();
        assertThat(grant.scopeFor(ID, ProgramAction.READ)).isEqualTo(DataScope.org(List.of(district)));
        verify(mapper, never()).insertProgram(any());
    }

    private static ProgramRow row(String programId, String pagePath, int order) {
        var row = new ProgramRow();
        row.programId = programId;
        row.name = programId;
        row.pagePath = pagePath;
        row.moduleId = "analytics";
        row.readUse = true;
        row.active = true;
        row.sortOrder = order;
        return row;
    }

    @Test void receiptWriteCapabilityDoesNotGrantWritePermissionToAReadOnlyPackage(){
        var receipt=row("yeobeakApplications","/pages/yeobeakApplications.html",125);
        receipt.writeUse=false;when(mapper.selectAllPrograms()).thenReturn(List.of(receipt));
        assertThat(programs.toProgram(receipt).supports(ProgramAction.WRITE)).isTrue();
        var packages=mock(PackageRepository.class);var access=new AccessService(packages,programs);
        var account=new Account("fixture","fixture","가상","pkg","fake",true,1);
        when(packages.findById("pkg")).thenReturn(Optional.of(new PermissionPackage("pkg","읽기",true,false,
                Map.of("yeobeakApplications",new ActionPermission(true,true,false,false)),DataScope.all())));
        assertThat(access.resolve(account).can("yeobeakApplications",ProgramAction.WRITE)).isFalse();
        verify(mapper,never()).updateProgram(any());verify(mapper,never()).insertProgram(any());
    }
}
