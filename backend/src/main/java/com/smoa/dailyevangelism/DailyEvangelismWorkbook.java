package com.smoa.dailyevangelism;

import static com.smoa.dailyevangelism.DailyEvangelismService.safe;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.GeneralSecurityException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.apache.poi.EncryptedDocumentException;
import org.apache.poi.poifs.crypt.Decryptor;
import org.apache.poi.poifs.crypt.EncryptionInfo;
import org.apache.poi.poifs.crypt.EncryptionMode;
import org.apache.poi.poifs.filesystem.FileMagic;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.CellCopyPolicy;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.VerticalAlignment;
import org.apache.poi.xssf.usermodel.XSSFCell;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.http.HttpStatus;

import com.smoa.common.ApiException;
import com.smoa.imports.DailySheets;
import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.DistrictOption;
import com.smoa.dailyevangelism.DailyEvangelismData.Employee;
import com.smoa.dailyevangelism.DailyEvangelismData.RecordedActivity;

final class DailyEvangelismWorkbook {
    private static final List<String> ACTIVITY = List.of("지역", "구역", "반", "이름", "활동여부", "일자", "구성원ID");
    private static final List<String> TARGET = List.of("지역", "구역", "반", "대상자", "인도자", "분류1", "분류2", "현재단계",
            "찾B", "콜링", "만픽", "찾A", "합B", "합A", "영따", "복음방", "신카접수", "센터등록", "입교",
            "탈락일", "탈락사유", "대상자ID", "도구", "성별", "나이", "거주지", "찾기장소", "찾기시간", "상담사","교사지역","교사구역","교사반","연락처");
    private static final List<String> TEACHER_DETAILS = List.of("상담사","교사지역","교사구역","교사반");
    private static final List<String> CHANGES = List.of("일자", "지역", "구역", "대상자ID", "대상자", "인도자", "변경구분",
            "이전단계", "변경단계", "탈락사유");
    private static final List<String> FINDING_STAGES = List.of("찾b", "콜링", "만픽", "찾a");
    private static final List<String> TEACHER_STAGES = List.of("합b", "합a", "육따", "영따", "복음방", "복신",
            "복a", "복b", "복c", "복d", "신카접수", "센터등록", "입교");
    private static final String PROMOTED = "상신";

    private DailyEvangelismWorkbook() {}

    static byte[] create(DistrictOption district, List<RecordedActivity> activity, List<Change> changes,
            Map<Change,Map<String,String>> details) throws IOException {
        return create(List.of(new Input(district,activity,changes,details)));
    }

    static byte[] create(List<Input> groups) throws IOException {
        try (var book = new XSSFWorkbook()) {
            makeSheet(book, "활동수", ACTIVITY);
            makeSheet(book, "찾기DB", TARGET);
            makeSheet(book, "교사DB", TARGET.stream().map(label -> switch(label) {
                case "지역" -> "인도자지역";
                case "구역" -> "인도자구역";
                case "반" -> "인도자반";
                default -> label;
            }).toList());
            if (groups.stream().anyMatch(Input::finalized)) makeSheet(book, "변경내역", CHANGES);
            applyGroups(book,groups,true);
            return bytes(book);
        }
    }

    record Input(DistrictOption district,List<RecordedActivity> activity,List<Change> changes,
            Map<Change,Map<String,String>> details,DailySheets.Data converted,boolean fromClean,List<Employee> roster) {
        Input(DistrictOption district,List<RecordedActivity> activity,List<Change> changes,
                Map<Change,Map<String,String>> details,DailySheets.Data converted,boolean fromClean) {
            this(district,activity,changes,details,converted,fromClean,List.of());
        }
        Input(DistrictOption district,List<RecordedActivity> activity,List<Change> changes,Map<Change,Map<String,String>> details) {
            this(district,activity,changes,details,null,false,List.of());
        }
        Input(DistrictOption district,List<RecordedActivity> activity,DailySheets.Data converted,boolean fromClean) {
            this(district,activity,List.of(),Map.of(),converted,fromClean,List.of());
        }
        boolean finalized() {return converted==null;}
        Input withRoster(List<Employee> value) {return new Input(district,activity,changes,details,converted,fromClean,List.copyOf(value));}
    }

    static byte[] apply(InputStream input,String password,List<Input> groups) throws IOException {
        InputStream buffered = FileMagic.prepareToCheckMagic(input);
        FileMagic format;
        try {
            format = FileMagic.valueOf(buffered);
        } catch (IOException ex) {
            throw invalidWorkbook();
        }
        if (format == FileMagic.OLE2) return applyEncrypted(buffered,password,groups);
        if (format != FileMagic.OOXML) throw invalidWorkbook();
        try (var book = workbook(buffered)) {
            applyGroups(book,groups,false);
            return bytes(book);
        }
    }

    private static void applyGroups(XSSFWorkbook book,List<Input> groups,boolean newWorkbook) {
        for (var group : ActivityRosterOrder.sortedGroups(groups)) {
            applyRows(book,group,newWorkbook);
            if (group.finalized()) updateHistory(book,group.district(),group.changes());
        }
        applyRegionalLeader(book,groups);
        orderActivityRows(book,groups);
        book.setForceFormulaRecalculation(true);
    }

    private static void applyRegionalLeader(XSSFWorkbook book,List<Input> groups) {
        var leader=ActivityRosterOrder.regionalLeader(groups);
        if(leader==null) return;
        var attendance=new Table(book.getSheet("활동수"),List.of("구역","이름","활동여부"),new LinkedHashMap<>());
        var matches=new ArrayList<Row>();
        for(Row row:attendance.sheet) if(row.getRowNum()>attendance.headerRow
                && normalized(attendance.text(row,"이름")).equals(normalized(leader.name()))
                && normalized(attendance.text(row,"구역")).equals(normalized(leader.district()))) matches.add(row);
        Row row;
        if(matches.isEmpty())row=attendance.addRow();
        else {
            row=matches.stream().filter(value->"1".equals(normalized(attendance.text(value,"반")).replaceFirst("^(\\d+)반$","$1")))
                    .min(java.util.Comparator.comparingInt(Row::getRowNum)).orElse(matches.getFirst());
            if(matches.size()>1&&!mergeLeaderRows(attendance,row,matches)) {
                workbookWarning(book,"활동수 · 중복 지역장 행의 추가 정보·수식·주석이 달라 기존 행을 보존했습니다. 지역장 행을 확인해 주세요.");return;
            }
        }
        attendance.put(row,"지역",leader.region());attendance.put(row,"구역",leader.district());
        attendance.put(row,"반",Integer.parseInt(leader.className()));attendance.put(row,"이름",leader.name());attendance.put(row,"활동여부",leader.status());
        groups.stream().flatMap(group->java.util.stream.Stream.concat(group.activity().stream().map(RecordedActivity::date),
                group.converted()==null?group.changes().stream().map(Change::date):java.util.stream.Stream.of(group.converted().date())))
                .max(LocalDate::compareTo).ifPresent(day->attendance.put(row,"일자",day));
    }

    private static boolean mergeLeaderRows(Table table,Row selected,List<Row> matches) {
        var known=ACTIVITY.stream().map(DailyEvangelismWorkbook::header).map(table.columns::get).filter(java.util.Objects::nonNull)
                .collect(java.util.stream.Collectors.toSet());
        var values=new LinkedHashMap<Integer,Cell>();
        for(Row row:matches)for(Cell cell:row) {
            if(cell.getCellType()==CellType.FORMULA||cell.getCellComment()!=null||cell.getHyperlink()!=null)return false;
            if(known.contains(cell.getColumnIndex())||cell.getCellType()==CellType.BLANK||cell.toString().isBlank())continue;
            var previous=values.putIfAbsent(cell.getColumnIndex(),cell);
            if(previous!=null&&!sameCellValue(previous,cell))return false;
        }
        // Copy missing extra information before clearing any duplicate identity. Extra cells in
        // the original duplicate row remain untouched, including their styles and annotations.
        for(var entry:values.entrySet()) {
            var target=selected.getCell(entry.getKey());
            if(target!=null&&target.getCellType()!=CellType.BLANK&&!target.toString().isBlank())continue;
            Cell source=entry.getValue();
            target=selected.getCell(entry.getKey(),Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);
            target.setCellStyle(source.getCellStyle());
            switch(source.getCellType()) {
                case NUMERIC->target.setCellValue(source.getNumericCellValue());
                case BOOLEAN->target.setCellValue(source.getBooleanCellValue());
                case ERROR->target.setCellErrorValue(source.getErrorCellValue());
                case STRING->target.setCellValue(source.getRichStringCellValue());
                default->target.setBlank();
            }
        }
        for(Row row:matches)if(row!=selected)for(int column:known) {
            Cell cell=row.getCell(column);if(cell!=null)cell.setBlank();
        }
        return true;
    }

    private static boolean sameCellValue(Cell left,Cell right) {
        if(left.getCellType()!=right.getCellType())return false;
        return switch(left.getCellType()) {
            case NUMERIC->Double.compare(left.getNumericCellValue(),right.getNumericCellValue())==0;
            case BOOLEAN->left.getBooleanCellValue()==right.getBooleanCellValue();
            case ERROR->left.getErrorCellValue()==right.getErrorCellValue();
            default->left.toString().equals(right.toString());
        };
    }

    private static void orderActivityRows(XSSFWorkbook book,List<Input> groups) {
        var sheet=book.getSheet("활동수");
        var table=new Table(sheet,List.of("구역","이름","활동여부"),new LinkedHashMap<>());
        var rows=new ArrayList<Row>();
        for(Row row:sheet) if(row.getRowNum()>table.headerRow && !blankCell(table.text(row,"이름"))) rows.add(row);
        if(rows.size()<2) return;
        var metadata=new java.util.HashMap<String,String>();
        for(var group:groups) {
            for(var person:group.roster()) metadata.put(activityKey(group.district().regionName(),group.district().name(),person.name(),person.className()),person.titleName());
            for(var activity:group.activity()) metadata.putIfAbsent(activityKey(group.district().regionName(),group.district().name(),activity.name(),activity.className()),activity.titleName());
        }
        var leader=ActivityRosterOrder.regionalLeader(groups);
        java.util.function.Predicate<Row> regional=row->leader!=null
                && normalized(table.text(row,"이름")).equals(normalized(leader.name()))
                && normalized(table.text(row,"구역")).equals(normalized(leader.district()));
        var ordered=rows.stream().sorted((left,right)->{
            int compared=Boolean.compare(!regional.test(left),!regional.test(right));if(compared!=0)return compared;
            compared=ActivityRosterOrder.names(table.text(left,"지역"),table.text(right,"지역"));if(compared!=0)return compared;
            compared=Integer.compare(ActivityRosterOrder.number(table.text(left,"구역")),ActivityRosterOrder.number(table.text(right,"구역")));if(compared!=0)return compared;
            compared=ActivityRosterOrder.names(table.text(left,"구역"),table.text(right,"구역"));if(compared!=0)return compared;
            var one=metadata.get(activityKey(table.text(left,"지역"),table.text(left,"구역"),table.text(left,"이름"),table.text(left,"반")));
            var two=metadata.get(activityKey(table.text(right,"지역"),table.text(right,"구역"),table.text(right,"이름"),table.text(right,"반")));
            if(one==null&&two==null)return Integer.compare(left.getRowNum(),right.getRowNum());
            compared=Integer.compare(one==null?4:ActivityRosterOrder.roleRank(one),two==null?4:ActivityRosterOrder.roleRank(two));if(compared!=0)return compared;
            compared=ActivityRosterOrder.names(table.text(left,"이름"),table.text(right,"이름"));
            return compared!=0?compared:Integer.compare(left.getRowNum(),right.getRowNum());
        }).toList();
        if(java.util.stream.IntStream.range(0,rows.size()).allMatch(index->rows.get(index)==ordered.get(index))) return;
        var positions=rows.stream().map(Row::getRowNum).toList();
        if(rows.stream().anyMatch(row->{for(Cell cell:row)if(cell.getCellComment()!=null)return true;return false;})
                ||sheet.getSheetConditionalFormatting().getNumConditionalFormattings()>0) {
            workbookWarning(book,"활동수 · 주석 또는 조건부 서식이 있어 값과 서식을 보존하고 정렬은 적용하지 않았습니다.");return;
        }
        if(sheet.getMergedRegions().stream().anyMatch(range->positions.stream().anyMatch(index->index>=range.getFirstRow()&&index<=range.getLastRow()))) {
            workbookWarning(book,"활동수 · 병합된 구성원 행이 있어 값과 서식을 보존하고 정렬은 적용하지 않았습니다.");return;
        }
        String temporary="SMOA 활동 정렬";int suffix=0;
        while(book.getSheet(temporary)!=null)temporary="SMOA 활동 정렬 "+(++suffix);
        var scratch=book.createSheet(temporary);
        var policy=new CellCopyPolicy.Builder().cellValue(true).cellStyle(true).cellFormula(true).rowHeight(true).mergedRegions(false).build();
        try {
            for(Row row:rows) scratch.copyRows(List.of(row),row.getRowNum(),policy);
            var output=(org.apache.poi.xssf.usermodel.XSSFSheet)sheet;
            for(int index=0;index<ordered.size();index++) output.copyRows(List.of(scratch.getRow(ordered.get(index).getRowNum())),positions.get(index),policy);
        } finally {book.removeSheetAt(book.getSheetIndex(scratch));}
    }

    private static String activityKey(String region,String district,String name,String className) {
        return normalized(region)+"/"+districtKey(district)+"/"+normalized(name)+"/"+normalized(className).replaceFirst("^(\\d+)반$","$1");
    }

    private static void workbookWarning(XSSFWorkbook book,String message) {
        Sheet sheet=book.getSheet("SMOA 반영 확인");if(sheet==null)sheet=makeSheet(book,"SMOA 반영 확인",List.of("검토 사항"));
        for(Row row:sheet)if(row.getCell(0)!=null&&message.equals(row.getCell(0).toString()))return;
        append(sheet.createRow(sheet.getLastRowNum()+1),message);
    }

    private static void updateHistory(XSSFWorkbook book,DistrictOption district,List<Change> changes) {
        var sheet = book.getSheet("변경내역");
        if (sheet==null || changes.isEmpty()) return;
        var headers = sheet.getRow(0);
        if (headers==null) return;
        var formatter = new DataFormatter(Locale.KOREAN);
        for (int i=0;i<CHANGES.size();i++)
            if (!CHANGES.get(i).equals(formatter.formatCellValue(headers.getCell(i)))) return;
        var recorded = new java.util.HashSet<List<String>>();
        var drops = new LinkedHashMap<List<String>,List<Row>>();
        for (int index=1;index<=sheet.getLastRowNum();index++) {
            var row = sheet.getRow(index);
            if (row==null) continue;
            var values=java.util.stream.IntStream.range(0,CHANGES.size())
                    .mapToObj(i -> formatter.formatCellValue(row.getCell(i))).toList();
            recorded.add(values);
            if ("탈락".equals(values.get(6))) drops.computeIfAbsent(values.subList(0,9),ignored -> new ArrayList<>()).add(row);
        }
        for (Change row : changes) {
            var values=java.util.stream.Stream.of(row.date(),district.regionName(),district.name(),row.personId(),safe(row.name()),
                    safe(row.employeeName()),action(row),DailyEvangelismRules.displayStage(row.fromStage()),
                    DailyEvangelismRules.displayStage(row.toStage()),safe(row.dropReason())).map(value -> java.util.Objects.toString(value,"")).toList();
            if (!recorded.add(values)) continue;
            if ("DROP".equals(row.action()) && !blankCell(values.get(9))) {
                var same=drops.getOrDefault(values.subList(0,9),List.of());
                if (same.size()==1) {
                    var old=same.getFirst().getCell(9,Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);
                    if (old.getCellType()!=CellType.FORMULA && blankCell(formatter.formatCellValue(old))) {
                        old.setCellValue(values.get(9));
                        continue;
                    }
                }
            }
            Row output = sheet.createRow(sheet.getLastRowNum()+1);
            append(output,row.date(),district.regionName(),district.name(),row.personId(),safe(row.name()),
                    safe(row.employeeName()),action(row),DailyEvangelismRules.displayStage(row.fromStage()),
                    DailyEvangelismRules.displayStage(row.toStage()),safe(row.dropReason()));
        }
    }
    private static byte[] applyEncrypted(InputStream input,String password,List<Input> groups) {
        try (var encrypted = new POIFSFileSystem(input)) {
            if (!encrypted.getRoot().hasEntry("EncryptedPackage")) throw invalidWorkbook();
            if (password == null || password.isEmpty()) {
                throw ApiException.badRequest("WORKBOOK_PASSWORD_REQUIRED", "누적 엑셀 파일의 열기 비밀번호를 입력해 주세요.");
            }
            try (InputStream decrypted = unlocked(encrypted, password); var book = workbook(decrypted)) {
                applyGroups(book,groups,false);
                return encrypt(book, password);
            }
        } catch (EncryptedDocumentException | IllegalArgumentException | IOException ex) {
            throw unsupportedEncryption();
        }
    }

    private static XSSFWorkbook workbook(InputStream input) {
        try {
            return new XSSFWorkbook(input);
        } catch (EncryptedDocumentException | IllegalArgumentException | IOException ex) {
            throw invalidWorkbook();
        }
    }

    private static InputStream unlocked(POIFSFileSystem encrypted, String password) {
        try {
            var decryptor = Decryptor.getInstance(new EncryptionInfo(encrypted));
            if (!decryptor.verifyPassword(password)) {
                throw ApiException.badRequest("WORKBOOK_PASSWORD_INVALID", "누적 엑셀 파일의 비밀번호가 올바르지 않습니다.");
            }
            return decryptor.getDataStream(encrypted);
        } catch (GeneralSecurityException | IOException | EncryptedDocumentException ex) {
            throw unsupportedEncryption();
        }
    }

    private static byte[] encrypt(XSSFWorkbook book, String password) {
        try (var encrypted = new POIFSFileSystem(); var result = new ByteArrayOutputStream()) {
            var encryptor = new EncryptionInfo(EncryptionMode.agile).getEncryptor();
            encryptor.confirmPassword(password);
            try (var clear = encryptor.getDataStream(encrypted)) {
                book.write(clear);
            }
            encrypted.writeFilesystem(result);
            return result.toByteArray();
        } catch (GeneralSecurityException | IOException | EncryptedDocumentException ex) {
            throw new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, "WORKBOOK_ENCRYPTION_FAILED",
                    "누적 엑셀을 다시 암호화하지 못했습니다.");
        }
    }

    private static ApiException invalidWorkbook() {
        return ApiException.badRequest("INVALID_REPORT_WORKBOOK", "누적 엑셀 파일 형식과 시트 이름을 확인해 주세요.");
    }

    private static ApiException unsupportedEncryption() {
        return ApiException.badRequest("WORKBOOK_ENCRYPTION_UNSUPPORTED", "지원되는 Office 암호화 형식의 XLSX 파일을 선택해 주세요.");
    }

    private static void applyRows(XSSFWorkbook book,Input group,boolean newWorkbook) {
        var district=group.district();
        var activity=group.activity();
        var details=group.details();
        boolean finalized=group.finalized();
        var dateStyles = new LinkedHashMap<String, CellStyle>();
        Table attendance = new Table(book.getSheet("활동수"), List.of("구역", "이름", "활동여부"), dateStyles);
        Table finding = new Table(book.getSheet("찾기DB"), List.of("구역", "대상자", "인도자", "현재단계", "찾B"), dateStyles);
        Table teacher = new Table(book.getSheet("교사DB"), List.of("구역", "대상자", "인도자", "현재단계", "합B"), dateStyles);
        List<String> warnings = new ArrayList<>();
        if (!attendance.has("일자") && activity.stream().map(RecordedActivity::date).distinct().limit(2).count() > 1) {
            throw ApiException.badRequest("WORKBOOK_DATE_REQUIRED", "활동수에 날짜 열이 없으면 하루씩 반영해 주세요.");
        }
        for (RecordedActivity entry : activity.stream().sorted(ActivityRosterOrder.activities()).toList()) {
            String memberId=entry.employeeId()>0 ? Long.toString(entry.employeeId()) : "";
            List<Row> matches = attendance.matches(district, memberId, entry.name(), null,
                    entry.className(), entry.date());
            if (matches.size() > 1) {
                warnings.add("활동수에서 동일한 이름의 행을 여러 개 찾았습니다. " + entry.date() + " " + safe(entry.name()));
                continue;
            }
            Row row = matches.isEmpty() ? attendance.addRow() : matches.getFirst();
            if (!matches.isEmpty() && !finalized) {
                if (attendance.formula(row,"활동여부")) warnings.add("활동수 · "+safe(entry.name())+" · 활동 상태 셀에 수식이 있습니다.");
                else attendance.put(row,"활동여부",entry.status());
                continue;
            }
            attendance.put(row, "지역", district.regionName());
            attendance.put(row, "구역", district.name());
            attendance.put(row, "반", entry.className());
            attendance.put(row, "이름", safe(entry.name()));
            attendance.put(row, "활동여부", entry.status());
            attendance.put(row, "일자", entry.date());
            attendance.put(row, "구성원ID", memberId);
        }
        if (group.converted()!=null) {
            ConvertedCumulative.apply(finding,teacher,district,group.converted(),newWorkbook,group.fromClean(),warnings);
        }
        for (Change change : group.changes()) {
            String next = DailyEvangelismRules.displayStage(change.toStage());
            String current = DailyEvangelismRules.displayStage(change.fromStage());
            boolean isDrop = "DROP".equals(change.action());
            boolean isReturn = returning(change);
            boolean metadataOnly = "DETAIL".equals(change.action());
            boolean rollback=metadataOnly && "true".equals(details.getOrDefault(change,Map.of()).get("_stageRollback"));
            String stage = isDrop || isReturn ? current : next;
            if (FINDING_STAGES.contains(header(current)) && !isDrop && TEACHER_STAGES.contains(header(next))) {
                promote(finding, teacher, district, change, current, next, warnings, newWorkbook);
                if(details.containsKey(change)) {
                    for (var table:List.of(finding,teacher)) {
                        var contactRows=targetMatches(table,district,change);
                        if (contactRows.size()==1) fillContact(table,contactRows.getFirst(),details.get(change));
                    }
                    var matched=targetMatches(teacher,district,change);
                    if(matched.size()==1 && !teacher.hasLaterMilestone(matched.getFirst(),change.date())
                            && change.date().equals(teacher.readDate(matched.getFirst(),next,change.date())))
                        addDetails(teacher,matched.getFirst(),details.get(change),finalized,next);
                }
                continue;
            }
            if (!FINDING_STAGES.contains(header(stage)) && !TEACHER_STAGES.contains(header(stage))) {
                warn(warnings, change, "반영할 현재 단계를 확인해 주세요.");
                continue;
            }
            Table selected = TEACHER_STAGES.contains(header(stage)) ? teacher : finding;
            List<Row> matches = targetMatches(selected, district, change);
            if (matches.size() > 1) {
                warn(warnings, change, "대상자 행이 여러 개 일치합니다.");
                continue;
            }
            Row row = matches.isEmpty() ? null : matches.getFirst();
            if (row!=null && details.containsKey(change)) fillContact(selected,row,details.get(change));
            if (isReturn) {
                if (row == null) {
                    if (newWorkbook && change.findDate()!=null) {
                        row = selected.addRow();
                        describe(selected,row,district,change);
                        selected.put(row,"현재단계",stage);
                        selected.put(row,"찾B",change.findDate());
                        if (details.containsKey(change)) addDetails(selected,row,details.get(change),finalized,stage);
                    } else warn(warnings,change,"복귀를 반영할 기존 대상자 행을 찾지 못했습니다.");
                } else if (selected.hasClosure(row) && !selected.reopen(row,change.date())) {
                    warn(warnings,change,"복귀일 이후의 탈락 기록 또는 탈락 셀의 수식을 확인해 주세요.");
                }
                continue;
            }
            if (isDrop) {
                if (row==null && newWorkbook) {
                    row=selected.addRow();
                    describe(selected,row,district,change);
                    selected.put(row,"현재단계",stage);
                    selected.put(row,"찾B",change.findDate());
                    if (details.containsKey(change)) addDetails(selected,row,details.get(change),finalized,stage);
                }
                if (row == null) {
                    warn(warnings, change, "탈락을 반영할 기존 대상자 행을 찾지 못했습니다.");
                } else if (selected.canDrop(row, change.date(), change.dropReason()) && !selected.hasLaterMilestone(row,change.date())) {
                    selected.close(row, change.date(), change.dropReason());
                } else {
                    warn(warnings, change, "이미 기록된 탈락 정보 또는 탈락 셀의 수식을 확인해 주세요.");
                }
                continue;
            }
            if (row == null && rollback) {
                warn(warnings,change,"단계 정정을 반영할 기존 대상자 행을 찾지 못했습니다.");continue;
            }
            if (row == null) row = selected.addRow();
            boolean later = finalized && selected.hasLaterMilestone(row,change.date());
            if (!later) {
                describe(selected, row, district, change);
                if (details.containsKey(change)) addDetails(selected,row,details.get(change),finalized,stage,sameBokshinGroup(change));
            }
            if (metadataOnly) {
                if(rollback && !later) selected.put(row,"현재단계",stage);
                else selected.putIfBlank(row,"현재단계",stage);
                selected.putIfBlank(row,"찾B",change.findDate());
            } else recordStage(selected, row, change, next);
        }
        if (!warnings.isEmpty()) {
            Sheet sheet = book.getSheet("SMOA 반영 확인");
            if (sheet == null) sheet = makeSheet(book, "SMOA 반영 확인", List.of("검토 사항"));
            var recorded = new java.util.HashSet<String>();
            for (Row row : sheet) {
                var cell = row.getCell(0);
                if (cell != null && cell.getCellType() == CellType.STRING) recorded.add(cell.getStringCellValue());
            }
            for (String message : warnings) {
                if (recorded.add(message)) append(sheet.createRow(sheet.getLastRowNum() + 1), message);
            }
        }
    }

    private static void addDetails(Table table,Row row,Map<String,String> fields,boolean finalized,String stage) {
        addDetails(table,row,fields,finalized,stage,false);
    }

    private static void addDetails(Table table,Row row,Map<String,String> fields,boolean finalized,String stage,boolean preserveBokshin) {
        // Existing cumulative workbooks own their descriptive cells. A daily report updates
        // stage dates; it must not replace a manually registered address, classification or teacher.
        if (table.isNew(row)) for(String field:List.of("도구","성별","나이","거주지","찾기장소","찾기시간"))
            if (fields.containsKey(field)) table.putIfBlank(row,field,safe(fields.get(field)));
        fillTeacher(table,row,fields,stage);
        fillContact(table,row,fields);
        if (finalized && "v1".equals(fields.get("_stageDates"))) {
            for (String milestone:List.of("만픽","찾A","합B","합A","영따","복음방","신카접수","센터등록")) {
                if (!fields.containsKey(milestone)) continue;
                var value=DailyEvangelismRules.storedDate(fields.get(milestone).replace("-",""));
                if (value==null && !fields.get(milestone).isBlank()) throw invalidWorkbook();
                if (preserveBokshin && "복음방".equals(milestone)) {
                    if(value!=null)table.putIfBlank(row,milestone,value);
                    continue;
                }
                if (value==null) table.clear(row,milestone);
                else table.put(row,milestone,value);
            }
        }
    }

    private static void fillContact(Table table,Row row,Map<String,String> fields) {
        // The authorized contact column carries the complete number; free text still uses safe().
        String phone=fields.getOrDefault("연락처","");
        if(!phone.isBlank()) table.putIfBlank(row,"연락처",phone);
    }

    static boolean teacherStage(String stage) {
        String value=header(stage);
        return "찾a".equals(value)||TEACHER_STAGES.contains(value);
    }

    static void fillTeacher(Table table,Row row,Map<String,String> fields,String stage) {
        if (!teacherStage(stage)) return;
        String existing=table.text(row,"상담사"),incoming=java.util.Objects.toString(fields.get("상담사"),"");
        if(blankCell(incoming))incoming=java.util.Objects.toString(fields.get("교사명"),"");
        if(!blankCell(existing)&&!blankCell(incoming)&&!normalized(existing).equals(normalized(incoming)))return;
        for(String field:TEACHER_DETAILS) {
            String value=fields.get(field);
            if (field.equals("상담사") && blankCell(java.util.Objects.toString(value,""))) value=fields.get("교사명");
            table.putIfBlank(row,field,safe(value));
        }
    }

    private static void promote(Table finding, Table teacher, DistrictOption district, Change change, String current,
            String next, List<String> warnings, boolean newWorkbook) {
        List<Row> sources = targetMatches(finding, district, change);
        List<Row> destinations = targetMatches(teacher, district, change);
        if (sources.size() > 1 || destinations.size() > 1) {
            warn(warnings, change, "상신 대상자 행이 여러 개 일치합니다.");
            return;
        }
        Row source = sources.isEmpty() ? null : sources.getFirst();
        Row destination = destinations.isEmpty() ? null : destinations.getFirst();
        if (source == null && (!newWorkbook || change.findDate() == null)) {
            warn(warnings, change, "상신할 찾기DB의 기존 대상자 행을 찾지 못했습니다.");
            return;
        }
        if (source != null && !finding.canClose(source, change.date(), PROMOTED)) {
            warn(warnings, change, "찾기DB의 기존 탈락 정보 또는 탈락 셀의 수식을 확인해 주세요.");
            return;
        }
        if (!teacher.has(next) || (destination != null && !teacher.canRecordStage(destination, next, change.date()))) {
            warn(warnings, change, "상신할 교사DB의 단계 날짜나 수식을 확인해 주세요.");
            return;
        }
        if (destination != null && teacher.hasClosure(destination)) {
            if (source != null && finding.sameClosure(source, change.date(), PROMOTED)
                    && change.date().equals(teacher.readDate(destination, next, change.date()))) return;
            warn(warnings, change, "교사DB에 기존 탈락 정보가 있습니다.");
            return;
        }
        if (source == null) {
            source = finding.addRow();
            describe(finding, source, district, change);
            finding.put(source, "현재단계", current);
            finding.put(source, "찾B", change.findDate());
        }
        if (destination == null) destination = teacher.addRow();
        // Also repair blanks in an existing teacher row during a replay; preserve every recorded
        // date and formula unless an explicit authoritative detail snapshot corrects it below.
        if(!teacher.hasLaterMilestone(destination,change.date())) {
            for(String step:List.of("찾B","만픽","찾A"))
                teacher.putIfBlank(destination,step,finding.readDate(source,step,change.date()));
            for(String field:List.of("반","분류1","분류2","도구","성별","나이","거주지","찾기장소","찾기시간","상담사","교사지역","교사구역","교사반","연락처"))
                teacher.putIfBlank(destination,field,finding.text(source,field));
            describe(teacher, destination, district, change);
        }
        recordStage(teacher, destination, change, next);
        finding.close(source, change.date(), PROMOTED);
    }

    private static List<Row> targetMatches(Table table, DistrictOption district, Change change) {
        return table.matches(district, change.personId(), change.name(), change.employeeName(), null, null);
    }

    private static void describe(Table table, Row row, DistrictOption district, Change change) {
        if (!table.isNew(row)) return;
        table.putIfBlank(row, "지역", district.regionName());
        table.putIfBlank(row, "구역", district.name());
        table.putIfBlank(row, "반", change.className());
        table.putIfBlank(row, "대상자", safe(change.name()));
        table.putIfBlank(row, "인도자", safe(change.employeeName()));
        table.putIfBlank(row, "분류1", change.type1());
        table.putIfBlank(row, "분류2", change.type2());
        table.putIfBlank(row, "대상자ID", change.personId());
    }

    private static void recordStage(Table table, Row row, Change change, String stage) {
        if (!table.hasLaterMilestone(row, change.date())) table.put(row, "현재단계", stage);
        table.putIfBlank(row, "찾B", change.findDate());
        // Confirmed changes carry the authoritative milestone, including date corrections.
        if (!sameBokshinGroup(change))
            table.put(row, stage, "찾B".equals(stage) && change.findDate() != null ? change.findDate() : change.date());
    }

    private static boolean sameBokshinGroup(Change change) {
        return "복음방".equals(header(DailyEvangelismRules.displayStage(change.fromStage())))
                && "복음방".equals(header(DailyEvangelismRules.displayStage(change.toStage())));
    }

    private static void warn(List<String> warnings, Change change, String reason) {
        warnings.add(change.date() + " " + safe(change.name()) + " · " + reason);
    }

    static boolean returning(Change change) {
        return "STAGE".equals(change.action()) && DailyEvangelismRules.blank(change.toStage());
    }

    private static String action(Change change) {
        if (returning(change)) return "복귀";
        return switch (change.action()) {
            case "NEW" -> "신규";
            case "DROP" -> "탈락";
            case "DETAIL" -> "정보 수정";
            default -> "단계 변경";
        };
    }

    private static Sheet makeSheet(XSSFWorkbook book, String name, List<String> columns) {
        Sheet sheet = book.createSheet(name);
        var body=book.createCellStyle();
        body.setAlignment(HorizontalAlignment.CENTER);
        body.setVerticalAlignment(VerticalAlignment.CENTER);
        append(sheet.createRow(0), columns.toArray());
        for (int index = 0; index < columns.size(); index++) {
            sheet.setColumnWidth(index, 16 * 256);
            sheet.setDefaultColumnStyle(index,body);
        }
        sheet.createFreezePane(0, 1);
        return sheet;
    }

    private static byte[] bytes(XSSFWorkbook book) throws IOException {
        try (var out = new ByteArrayOutputStream()) {
            book.write(out);
            return out.toByteArray();
        }
    }

    private static void append(Row row, Object... values) {
        for (int index = 0; index < values.length; index++) {
            if (values[index] != null) write(row.createCell(index), values[index]);
        }
    }

    private static void write(Cell cell, Object value) {
        if (value==null || blankCell(value.toString())) cell.setBlank();
        else if (value instanceof Number n) cell.setCellValue(n.doubleValue());
        else cell.setCellValue(value.toString());
    }

    private static String normalized(String value) {
        return value == null ? "" : java.text.Normalizer.normalize(value, java.text.Normalizer.Form.NFKC)
                .replaceAll("\\s+", "").toLowerCase(Locale.ROOT);
    }

    private static String districtKey(String value) {
        return normalized(value).replaceFirst("^(\\d+)구역$", "$1");
    }

    static final class Table {
        private final Sheet sheet;
        private final int headerRow;
        private final Map<String, Integer> columns;
        private final Map<String, CellStyle> dateStyles;
        private final java.util.Set<Integer> addedRows=new java.util.HashSet<>();
        private final DataFormatter format = new DataFormatter(Locale.KOREAN);

        Table(Sheet sheet, List<String> required, Map<String, CellStyle> dateStyles) {
            this.sheet = sheet;
            this.dateStyles = dateStyles;
            if (sheet == null) {
                throw ApiException.badRequest("INVALID_REPORT_WORKBOOK", "활동수, 찾기DB, 교사DB 시트가 있는 엑셀을 선택해 주세요.");
            }
            int index = 0;
            Map<String, Integer> recognized = new LinkedHashMap<>();
            for (; index <= Math.min(49, sheet.getLastRowNum()); index++) {
                recognized.clear();
                Row row = sheet.getRow(index);
                if (row == null) continue;
                for (Cell cell : row) recognized.putIfAbsent(header(format.formatCellValue(cell)), cell.getColumnIndex());
                if (required.contains("대상자") && recognized.containsKey("이름")) {
                    recognized.putIfAbsent("대상자", recognized.get("이름"));
                }
                if (required.stream().map(DailyEvangelismWorkbook::header).allMatch(recognized::containsKey)) break;
            }
            if (!required.stream().map(DailyEvangelismWorkbook::header).allMatch(recognized::containsKey)) {
                throw ApiException.badRequest("INVALID_REPORT_WORKBOOK", sheet.getSheetName() + " 시트의 열 제목을 확인해 주세요.");
            }
            headerRow = index;
            columns = Map.copyOf(recognized);
        }

        List<Row> matches(DistrictOption district, String id, String name, String introducer, String className, LocalDate day) {
            var exact = new ArrayList<Row>();
            var byName = new ArrayList<Row>();
            for (int index = headerRow + 1; index <= sheet.getLastRowNum(); index++) {
                Row row = sheet.getRow(index);
                if (row == null || !districtKey(text(row, "구역")).equals(districtKey(district.name()))) continue;
                String region = text(row, "지역");
                if (!region.isBlank() && !normalized(region).equals(normalized(district.regionName()))) continue;
                if (day != null && has("일자") && !day.equals(readDate(row, "일자", day))) continue;
                String idCell = text(row, day == null ? "대상자ID" : "구성원ID");
                if (!id.isBlank() && id.equals(idCell)) exact.add(row);
                if (!id.isBlank() && !idCell.isBlank()) continue;
                String nameCell = text(row, day == null ? "대상자" : "이름");
                if (!normalized(name).equals(normalized(nameCell))) continue;
                if (day == null && (DailyEvangelismRules.blank(introducer)
                        || !normalized(introducer).equals(normalized(text(row, "인도자"))))) continue;
                String rowClass = text(row, "반");
                if (day != null && !DailyEvangelismRules.blank(className) && !rowClass.isBlank()
                        && !normalized(className).replaceFirst("^(\\d+)반$","$1").equals(normalized(rowClass).replaceFirst("^(\\d+)반$","$1"))) continue;
                byName.add(row);
            }
            return exact.isEmpty() ? byName : exact;
        }

        Row addRow() {
            String main=has("대상자")?"대상자":"이름";
            int last=headerRow;
            for(int index=headerRow+1;index<=sheet.getLastRowNum();index++) {
                Row row=sheet.getRow(index);
                if(row!=null && !blankCell(text(row,main))) last=index;
            }
            int next=last+1;
            var writable=java.util.stream.Stream.concat(TARGET.stream(),ACTIVITY.stream()).map(DailyEvangelismWorkbook::header)
                    .collect(java.util.stream.Collectors.toSet());
            while(next<=sheet.getLastRowNum()) {
                Row candidate=sheet.getRow(next);
                if(candidate==null || columns.entrySet().stream().filter(column->writable.contains(column.getKey())).allMatch(column->{
                    Cell cell=candidate.getCell(column.getValue());
                    return cell==null || cell.getCellType()!=CellType.FORMULA && blankCell(format.formatCellValue(cell).strip());
                })) break;
                next++;
            }
            Row row=sheet.getRow(next);
            boolean created=row==null;
            if(created) row=sheet.createRow(next);
            Row model=sheet.getRow(last);
            if(created && last>headerRow && model!=null) row.setHeight(model.getHeight());
            int width=Math.max(columns.values().stream().mapToInt(Integer::intValue).max().orElse(0)+1,
                    model==null?0:model.getLastCellNum());
            for(int col=0;col<width;col++) {
                Cell cell=row.getCell(col,Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);
                if (!explicitStyle(cell)) cell.setCellStyle(row.isFormatted()?row.getRowStyle():columnStyle(col,last));
                final int column=col;
                boolean editable=columns.entrySet().stream().anyMatch(entry->entry.getValue()==column&&writable.contains(entry.getKey()));
                if(editable&&cell.getCellType()!=CellType.FORMULA&&blankCell(format.formatCellValue(cell).strip()))cell.setBlank();
            }
            addedRows.add(next);
            extendRanges(next);
            return row;
        }

        boolean isNew(Row row) {return addedRows.contains(row.getRowNum());}

        private boolean explicitStyle(Cell cell) {
            return cell instanceof XSSFCell value && value.getCTCell().isSetS();
        }

        private CellStyle columnStyle(int col,int before) {
            for(int index=Math.min(before,sheet.getLastRowNum());index>headerRow;index--) {
                Row row=sheet.getRow(index);Cell sample=row==null?null:row.getCell(col);
                if(sample!=null && explicitStyle(sample)) return sample.getCellStyle();
            }
            CellStyle column=sheet.getColumnStyle(col);
            if(column!=null) return column;
            var centered=sheet.getWorkbook().createCellStyle();
            centered.setAlignment(HorizontalAlignment.CENTER);centered.setVerticalAlignment(VerticalAlignment.CENTER);
            sheet.setDefaultColumnStyle(col,centered);
            return centered;
        }

        private void extendRanges(int lastRow) {
            var worksheet=((org.apache.poi.xssf.usermodel.XSSFSheet)sheet).getCTWorksheet();
            if(worksheet.isSetAutoFilter()) {
                var filter=worksheet.getAutoFilter();filter.setRef(extendedRange(filter.getRef(),lastRow));
            }
            for(var table:((org.apache.poi.xssf.usermodel.XSSFSheet)sheet).getTables()) {
                var xml=table.getCTTable();
                if(xml.getTotalsRowCount()>0 && lastRow>=table.getEndRowIndex())
                    throw ApiException.badRequest("INVALID_REPORT_WORKBOOK","누적 엑셀 표의 합계 행 위에 빈 행을 만들어 주세요.");
                xml.setRef(extendedRange(xml.getRef(),lastRow));
                if(xml.isSetAutoFilter()) xml.getAutoFilter().setRef(extendedRange(xml.getAutoFilter().getRef(),lastRow));
            }
        }

        private String extendedRange(String ref,int row) {
            if(ref==null || ref.isBlank()) return ref;
            var range=org.apache.poi.ss.util.CellRangeAddress.valueOf(ref);
            if(range.getFirstRow()!=headerRow || row<=range.getLastRow()) return ref;
            range.setLastRow(row);return range.formatAsString();
        }

        boolean has(String input) {
            return columns.containsKey(header(input));
        }

        String text(Row row, String label) {
            Integer index = columns.get(header(label));
            return index == null ? "" : format.formatCellValue(row.getCell(index)).strip();
        }

        LocalDate readDate(Row row, String label, LocalDate reference) {
            Integer index = columns.get(header(label));
            Cell cell = index == null ? null : row.getCell(index);
            if (cell != null && cell.getCellType() == CellType.NUMERIC) {
                double serial=cell.getNumericCellValue();
                if (serial>0 && serial<2958466) return DateUtil.getLocalDateTime(serial,((XSSFWorkbook)sheet.getWorkbook()).isDate1904()).toLocalDate();
            }
            String date = text(row, label);
            var parsed = DailyEvangelismRules.storedDate(date);
            if (parsed != null || date.isBlank()) return parsed;
            try {
                return LocalDate.parse(date);
            } catch (java.time.format.DateTimeParseException ignored) {
                var shortDate = java.util.regex.Pattern.compile("(\\d{1,2})[./-](\\d{1,2})[.]?").matcher(date);
                if (!shortDate.matches()) return null;
                int month = Integer.parseInt(shortDate.group(1));
                int year = reference.getYear() + (reference.getMonthValue() == 12 && month == 1 ? 1
                        : reference.getMonthValue() == 1 && month == 12 ? -1 : 0);
                try {
                    return LocalDate.of(year, month, Integer.parseInt(shortDate.group(2)));
                } catch (java.time.DateTimeException invalid) {
                    return null;
                }
            }
        }

        boolean hasClosure(Row row) {
            return !blankCell(text(row, "탈락일")) || !blankCell(text(row, "탈락사유"));
        }

        boolean sameClosure(Row row, LocalDate date, String reason) {
            return date.equals(readDate(row, "탈락일", date)) && normalized(reason).equals(normalized(text(row, "탈락사유")));
        }

        boolean canClose(Row row, LocalDate date, String reason) {
            String incoming=java.util.Objects.toString(safe(reason),"").strip();
            String existing=text(row,"탈락사유");
            return has("탈락일") && !formula(row,"탈락일")
                    && (blankCell(text(row,"탈락일")) || date.equals(readDate(row,"탈락일",date)))
                    && (blankCell(incoming) || (has("탈락사유") && !formula(row,"탈락사유")
                        && (blankCell(existing) || existing.equals(incoming))));
        }

        boolean canDrop(Row row, LocalDate date, String reason) {
            if (!blankCell(text(row,"탈락일"))) return canClose(row,date,reason);
            return has("탈락일") && !formula(row,"탈락일") && (blankCell(java.util.Objects.toString(reason,""))
                    || (has("탈락사유") && !formula(row,"탈락사유")));
        }

        void close(Row row, LocalDate date, String reason) {
            put(row, "탈락일", date);
            if (!blankCell(java.util.Objects.toString(reason,""))) put(row, "탈락사유", safe(reason));
        }

        boolean reopen(Row row,LocalDate day) {
            var closed = readDate(row,"탈락일",day);
            if (closed==null || closed.isAfter(day) || formula(row,"탈락일") || formula(row,"탈락사유")
                    || PROMOTED.equals(text(row,"탈락사유"))) return false;
            clear(row,"탈락일");
            clear(row,"탈락사유");
            return true;
        }

        void clear(Row row,String label) {
            var index = columns.get(header(label));
            if (index==null || formula(row,label)) return;
            var cell=row.getCell(index);
            if (cell!=null) cell.setBlank();
        }

        boolean canRecordStage(Row row, String stage, LocalDate date) {
            return !formula(row, stage) && !formula(row, "현재단계")
                    && (blankCell(text(row, stage)) || date.equals(readDate(row, stage, date)));
        }

        boolean hasLaterMilestone(Row row, LocalDate date) {
            return java.util.stream.Stream.concat(FINDING_STAGES.stream(), TEACHER_STAGES.stream())
                    .map(stage -> readDate(row, stage, date)).anyMatch(value -> value != null && value.isAfter(date));
        }

        boolean formula(Row row, String label) {
            Integer index = columns.get(header(label));
            Cell cell = index == null ? null : row.getCell(index);
            return cell != null && cell.getCellType() == CellType.FORMULA;
        }

        void put(Row row, String label, Object value) {
            boolean hour = "찾기시간".equals(header(label));
            if (value == null || (blankCell(value.toString()) && !(hour && value.toString().strip().matches("0{1,2}")))) return;
            value = exportValue(label,value);
            Integer index = columns.get(header(label));
            if (index == null) return;
            Cell cell = row.getCell(index, Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);
            if (cell.getCellType() == CellType.FORMULA) return;
            if (!explicitStyle(cell)) cell.setCellStyle(row.isFormatted()?row.getRowStyle():columnStyle(index,row.getRowNum()-1));
            if (hour && value instanceof Number number) {
                // Midnight is a valid hour, while other workbook fields still treat placeholder 0 as blank.
                cell.setCellValue(number.doubleValue());
            } else if (value instanceof LocalDate date) {
                CellStyle source = cell.getCellStyle();
                if (!dateStyle(source)) {
                    String dateFormat=columnDateFormat(index);
                    cell.setCellStyle(dateStyles.computeIfAbsent(source.getIndex()+":"+dateFormat, unused -> {
                        var book = sheet.getWorkbook();
                        var style = book.createCellStyle();
                        style.cloneStyleFrom(source);
                        style.setDataFormat(book.createDataFormat().getFormat(dateFormat));
                        return style;
                    }));
                }
                cell.setCellValue(date);
            } else {
                write(cell, value);
            }
        }

        private String columnDateFormat(int index) {
            CellStyle column=sheet.getColumnStyle(index);
            if(column!=null && dateStyle(column)) return column.getDataFormatString();
            String fallback=null;
            for(int i=headerRow+1;i<=sheet.getLastRowNum();i++) {
                Row row=sheet.getRow(i);Cell cell=row==null?null:row.getCell(index);
                if(cell==null) continue;
                var style=cell.getCellStyle();
                if(!dateStyle(style))continue;
                if(cell.getCellType()==CellType.NUMERIC) return style.getDataFormatString();
                if(fallback==null) fallback=style.getDataFormatString();
            }
            return fallback==null?"m\"월\" d\"일\"":fallback;
        }

        private boolean dateStyle(CellStyle style) {
            if(DateUtil.isADateFormat(style.getDataFormat(),style.getDataFormatString()))return true;
            // POI does not recognize some Korean date formats with a text section (;@).
            // Detect date tokens outside literals, escaped characters and locale/color brackets.
            String format=java.util.Objects.toString(style.getDataFormatString(),"")
                    .replaceAll("\"[^\"]*\"|\\\\.|\\[[^\\]]*\\]","");
            return format.matches("(?is).*[yd].*");
        }

        void putIfBlank(Row row, String label, Object value) {
            String existing = text(row, label);
            boolean midnight = "찾기시간".equals(header(label)) && existing.strip().matches("0{1,2}");
            if (!midnight && blankCell(existing)) put(row, label, value);
        }
    }

    private static Object exportValue(String label,Object value) {
        String text=value.toString().strip();
        switch(header(label)) {
            case "반", "교사반" -> {
                String number=text.replaceAll("\\s","").replaceFirst("반$","");
                if(number.matches("[0-9]{1,3}"))return Integer.parseInt(number);
            }
            case "연락처" -> {
                if(!text.matches("\\+?[0-9 ()-]+"))return value;
                String digits=text.replaceAll("\\D","");
                if(digits.startsWith("82"))digits="0"+digits.substring(2);
                if(digits.matches("0[0-9]{10}"))return digits.substring(0,3)+"-"+digits.substring(3,7)+"-"+digits.substring(7);
                if(digits.matches("02[0-9]{7,8}"))return "02-"+digits.substring(2,digits.length()-4)+"-"+digits.substring(digits.length()-4);
                if(digits.matches("0[0-9]{9}"))return digits.substring(0,3)+"-"+digits.substring(3,6)+"-"+digits.substring(6);
            }
            case "찾기시간" -> {
                if(text.matches("([01][0-9]|2[0-3])[0-5][0-9]"))return Integer.parseInt(text.substring(0,2));
                var time=java.util.regex.Pattern.compile("^([01]?[0-9]|2[0-3])(?::[0-5][0-9](?::[0-5][0-9])?|시(?:\\s*[0-5]?[0-9]분)?)?$").matcher(text);
                if(time.matches())return Integer.parseInt(time.group(1));
            }
        }
        return value;
    }

    static boolean blankCell(String value) {
        return value.isBlank() || List.of("-", "–", "—", "0").contains(value);
    }

    static String milestoneStage(String value) {
        return "복음방".equals(header(value)) ? "복음방" : canonicalStage(value);
    }

    static String canonicalStage(String value) {
        return switch (header(value)) {
            case "찾b" -> "찾B"; case "찾a" -> "찾A";
            case "합b" -> "합B"; case "합a" -> "합A";
            case "복음방" -> switch (normalized(value)) {
                case "복c" -> "복C"; case "복b" -> "복B"; case "복a" -> "복A";
                default -> "복음방";
            };
            case "신카접수" -> "신카접수";
            default -> value;
        };
    }

    private static String header(String label) {
        return switch (normalized(label)) {
            case "부", "인도자지역", "인도자부" -> "지역";
            case "인도자구역", "인도구역" -> "구역";
            case "인도자반", "인도반" -> "반";
            case "성명", "활동자" -> "이름";
            case "활동상태" -> "활동여부";
            case "날짜", "보고일", "활동일자", "활동일" -> "일자";
            case "대상자명" -> "대상자";
            case "교사","교사명","상담사명","상담사/교사","상담사·교사","상담사/교사명" -> "상담사";
            case "전도도구" -> "도구";
            case "연령" -> "나이";
            case "거주지역" -> "거주지";
            case "찾은장소" -> "찾기장소";
            case "찾은시간" -> "찾기시간";
            case "전화번호","휴대폰번호","핸드폰번호","휴대전화번호","핸드폰","휴대폰","전화" -> "연락처";
            case "인도자명" -> "인도자";
            case "단계" -> "현재단계";
            case "찾b일", "찾b날짜", "찾은날짜", "찾기일" -> "찾b";
            case "만픽일", "만픽날짜" -> "만픽";
            case "찾a일", "찾a날짜" -> "찾a";
            case "합b일", "합b날짜" -> "합b";
            case "합a(육따)", "육따" -> "합a";
            case "영따일", "따기" -> "영따";
            case "복신", "복신일", "복음방신청서", "복음방일", "복a", "복b", "복c", "복d" -> "복음방";
            case "신커접수", "신가접수", "신카", "수강신청서", "수신서" -> "신카접수";
            case "센터등록일" -> "센터등록";
            case "입교일" -> "입교";
            case "탈락", "탈락일자", "탈락날짜", "탈락보고일" -> "탈락일";
            case "탈락이유" -> "탈락사유";
            case "분류1(개척/지인/가족)", "유형" -> "분류1";
            case "분류2(노방/소셜링/온라인/세미나/기타)" -> "분류2";
            default -> normalized(label);
        };
    }
}
