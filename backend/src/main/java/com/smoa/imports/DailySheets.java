package com.smoa.imports;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.zip.ZipInputStream;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.common.ApiException;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

/** SMOA 4.0.41 구역 일보 정리본. 구역이 없는 업데이트 시트는 원본 파일의 description으로 복원한다. */
public final class DailySheets {
    public static final String FORMAT = "SMOA 구역 일보 정리본";
    public static final String ACTIVITY = "활동자", FIND = "찾기", UPDATE = "업데이트", TIMES = "활동기록";
    public static final String FIRST = "분류1(개척/지인/가족)", SECOND = "분류2(노방/소셜링/온라인/세미나/기타)";
    public static final List<String> ACT = List.of("부","구역","반","이름","활동여부");
    public static final List<String> FINDING = List.of(FIRST,SECOND,"도구","단계","대상자","성별","나이","연락처","거주지","찾기장소","찾기시간",
            "지역","  구역","반","인도자","상담사","찾B","만픽","찾A","탈락","탈락사유");
    public static final List<String> UPDATES = List.of(FIRST,SECOND,"도구","단계","대상자","성별","나이","연락처","거주지","찾기장소","찾기시간",
            "인도자","상담사","찾B","만픽","찾A","탈락","탈락사유","합B","합A\n(육따)","영따","복신","신카접수","센터등록","입교");
    public static final List<String> TIME = List.of("날짜","활동자","활동장소","시작시간","종료시간","활동종류","활동메모","회차ID");
    private static final Set<String> DATES = Set.of("찾B","만픽","찾A","탈락","합B","합A\n(육따)","영따","복신","신카접수","센터등록","입교","날짜");
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Pattern ARCHIVE_DATE=Pattern.compile("^일보분석-(\\d{4}-\\d{2}-\\d{2})(?:[- (].*)?\\.xlsx$",Pattern.CASE_INSENSITIVE);
    private static final Pattern SUMMARY_DATE=Pattern.compile("^\\s*(\\d{1,2})/(\\d{1,2})\\s*\\([월화수목금토일]\\)\\s*전도 일일 보고 현황");
    private static final Pattern CELL_DATE=Pattern.compile("^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})$");
    public record Inspection(String date,String monthDay,List<String> sheets) {}
    public record Entry(String sheet, int line, String region, String district, Map<String,String> values,
                        String detailDate, String explicitPhone) {
        public Entry(String sheet,int line,String region,String district,Map<String,String> values) {
            this(sheet,line,region,district,values,null,null);
        }
        public String get(String key) { return Objects.toString(values.get(key),""); }
    }
    public record Data(LocalDate date, List<Entry> rows,List<String> summary, Set<String> activityDistricts) {
        public Data(LocalDate date,List<Entry> rows,List<String> summary) {this(date,rows,summary,null);}
        public Data(LocalDate date,List<Entry> rows) {this(date,rows,List.of());}
    }
    public static Data reportedData(Data data) {
        if(data.activityDistricts()==null) return data;
        var rows=data.rows().stream().filter(row->!ACTIVITY.equals(row.sheet()) || data.activityDistricts().contains(row.district())).toList();
        return new Data(data.date(),rows,data.summary(),data.activityDistricts());
    }
    private DailySheets() {}

    public static ApiException invalid(String message) { return ApiException.badRequest("INVALID_DAILY_WORKBOOK",message); }
    public static String key(String value) {
        return java.text.Normalizer.normalize(Objects.toString(value,""),java.text.Normalizer.Form.NFC).replaceAll("(?U)\\s+", "");
    }
    public static String identity(String name,String worker,String value) {
        try {
            var bytes=JSON.writeValueAsBytes(List.of(key(name),key(worker),value));
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (Exception e) { throw new IllegalStateException(e); }
    }
    public static String phone(String value) {
        if (value.contains("*") || value.startsWith("끝")) return "";
        return value.replaceAll("[^0-9]","").replaceFirst("^(?:0082|82)0?(1[016789][0-9]{7,8})$","0$1")
                .replaceFirst("^(1[016789][0-9]{7,8})$","0$1");
    }
    public static void checkZip(byte[] data) {
        if (data.length<4 || data.length>15*1024*1024 || data[0]!='P' || data[1]!='K') throw invalid("15MB 이하의 XLSX 파일을 선택하세요.");
        int parts=0; long total=0;
        try(var zip=new ZipInputStream(new ByteArrayInputStream(data))) {
            byte[] buf=new byte[16384];
            for(var part=zip.getNextEntry();part!=null;part=zip.getNextEntry()) {
                if (++parts>6000 || part.getName().endsWith("vbaProject.bin")) throw invalid("일반 XLSX 파일을 선택하세요.");
                for(int n;(n=zip.read(buf))!=-1;) {
                    total+=n;
                    if(total>75L*1024*1024) throw invalid("압축을 푼 통합문서 크기가 너무 큽니다.");
                }
            }
        } catch(IOException e){ throw invalid("엑셀 압축을 열 수 없습니다."); }
    }

    public static Inspection inspect(byte[] data,String fileName) {
        checkZip(data);
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(data))) {
            var meta=metadata(book);
            var info=inspect(book,meta,fileName);
            if(info.sheets().isEmpty()) throw invalid("활동자, 찾기 또는 업데이트 시트가 있는 일보 정리본을 선택하세요.");
            if (!meta.has("format") && info.sheets().size()<3 && info.sheets().stream().noneMatch(label -> matchesHeaders(book,label)))
                throw invalid("일보 정리본 시트의 열 제목과 순서를 확인하세요.");
            return info;
        } catch(ApiException ex) {throw ex;}
        catch(Exception ex) {throw invalid("일보 정리본 엑셀을 열 수 없습니다.");}
    }

    private static boolean matchesHeaders(XSSFWorkbook book,String label) {
        var row=book.getSheet(label).getRow(0);
        var headers=columns(label);
        if(row==null)return false;
        for(int i=0;i<headers.size();i++) {
            var cell=row.getCell(i);
            if(cell==null || cell.getCellType()!=CellType.STRING || !key(cell.getStringCellValue()).equalsIgnoreCase(key(headers.get(i))))return false;
        }
        for(int i=headers.size();i<row.getLastCellNum();i++) {
            var cell=row.getCell(i);
            if(cell!=null && cell.getCellType()!=CellType.BLANK && !(cell.getCellType()==CellType.STRING && cell.getStringCellValue().isBlank()))return false;
        }
        return true;
    }

    private static JsonNode metadata(XSSFWorkbook book) {
        String description=book.getProperties().getCoreProperties().getDescription();
        if(description!=null && description.stripLeading().startsWith("{")) {
            try {
                var parsed=JSON.readTree(description);
                if(FORMAT.equals(parsed.path("format").asText()))return parsed;
            } catch(IOException ignored) { /* 일반 XLSX의 설명도 허용한다. */ }
        }
        return JSON.createObjectNode();
    }

    private static String isoDay(String value) {
        try {
            LocalDate day=LocalDate.parse(value);
            return day.getYear()>=1900 ? day.toString() : "";
        } catch(DateTimeParseException ex) {return "";}
    }

    private static Inspection inspect(XSSFWorkbook book,JsonNode meta,String fileName) {
        var available=List.of(ACTIVITY,FIND,UPDATE).stream().filter(label->book.getSheet(label)!=null).toList();
        String date=isoDay(meta.path("date").asText(""));
        var archive=ARCHIVE_DATE.matcher(Objects.toString(fileName,""));
        if(date.isEmpty() && archive.matches()) date=isoDay(archive.group(1));
        String monthDay="";
        var summary=book.getSheet("활동자보고");
        if(summary!=null && summary.getRow(1)!=null) {
            var cell=summary.getRow(1).getCell(0);
            if(cell!=null && cell.getCellType()==CellType.STRING) {
                var label=SUMMARY_DATE.matcher(cell.getStringCellValue());
                if(label.find()) {
                    try {monthDay=java.time.MonthDay.of(Integer.parseInt(label.group(1)),Integer.parseInt(label.group(2))).toString().substring(2);}
                    catch(java.time.DateTimeException ex) {throw invalid("활동자보고의 보고일을 확인하세요.");}
                }
            }
        }
        return new Inspection(date,monthDay,available);
    }

    public static Data read(byte[] data, LocalDate day, Set<String> selected, String defaultDistrict) {
        return read(data,day,selected,defaultDistrict,"");
    }
    public static Data read(byte[] data, LocalDate day, Set<String> selected, String defaultDistrict,String fileName) {
        if (selected.isEmpty() || !Set.of(ACTIVITY,FIND,UPDATE,TIMES).containsAll(selected)) throw invalid("불러올 시트를 선택하세요.");
        checkZip(data);
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(data))) {
            var meta=metadata(book);
            var info=inspect(book,meta,fileName);
            if((!info.date().isEmpty() && !day.toString().equals(info.date()))
                    || (!info.monthDay().isEmpty() && !day.toString().substring(5).equals(info.monthDay())))
                throw invalid("선택한 보고일과 정리본의 날짜가 다릅니다.");
            Set<String> reported=null;
            if(meta.path("activityDistricts").isArray()) {
                reported=new java.util.LinkedHashSet<>();
                for(var district:meta.path("activityDistricts")) {
                    if(!district.isTextual() || district.asText().length()>100 || reported.size()>10000) throw invalid("활동 보고 구역을 확인하세요.");
                    reported.add(district.asText());
                }
            }
            List<Entry> rows=new ArrayList<>();
            for(String name:List.of(ACTIVITY,FIND,UPDATE,TIMES)) {
                if(!selected.contains(name)) continue;
                var sheet=book.getSheet(name);
                if(sheet==null || sheet.getRow(0)==null) throw invalid(name+" 시트를 찾을 수 없습니다.");
                List<String> headers=columns(name);
                var first=sheet.getRow(0);
                int count=headers.size();
                if(name.equals(TIMES) && first.getLastCellNum()==count-1) count--;
                for(int i=0;i<count;i++) if(!key(cell(first.getCell(i),"",book)).equalsIgnoreCase(key(headers.get(i))))
                    throw invalid(name+" 시트의 열 제목과 순서를 확인하세요.");
                for(int i=count;i<first.getLastCellNum();i++) if(!cell(first.getCell(i),"",book).isBlank())
                    throw invalid(name+" 시트의 열 제목과 순서를 확인하세요.");
                if(sheet.getLastRowNum()>30000) throw invalid("시트당 30,000행 이하로 나눠 주세요.");
                for(var row:sheet) {
                    if(row.getRowNum()==0) continue;
                    var values=new LinkedHashMap<String,String>();
                    for(int i=0;i<count;i++) {
                        String val=cell(row.getCell(i),headers.get(i),book);
                        if(!val.isBlank()) values.put(headers.get(i),val);
                    }
                    if(values.isEmpty()) continue;
                    for(int i=count;i<row.getLastCellNum();i++) if(!cell(row.getCell(i),"",book).isBlank()) throw invalid(name+" 시트에 양식 밖의 값이 있습니다.");
                    var region=values.getOrDefault(name.equals(ACTIVITY)?"부":"지역","");
                    var district=values.getOrDefault(name.equals(ACTIVITY)?"구역":"  구역","");
                    if(name.equals(UPDATE)) {
                        var worker=values.getOrDefault("인도자",""); var target=values.getOrDefault("대상자","");
                        var byDate=meta.path("updateDistricts").get(identity(target,worker,values.getOrDefault("찾B","")));
                        var byPhone=meta.path("updateDistrictsByContact").get(identity(target,worker,phone(values.getOrDefault("연락처",""))));
                        if(byPhone!=null && byPhone.isTextual()) district=byPhone.asText();
                        else if(byDate!=null && byDate.isTextual()) district=byDate.asText();
                        else if(byDate!=null || byPhone!=null) throw invalid("업데이트 "+(row.getRowNum()+1)+"행의 원본 구역이 여러 곳입니다.");
                    }
                    // 원본 구역을 찾는 키는 데스크톱처럼 셀의 날짜 원문으로 만든 뒤 날짜를 정규화한다.
                    values.replaceAll((column,value)->DATES.contains(column) ? normalizeCellDate(value) : value);
                    String contact=phone(values.getOrDefault("연락처",""));
                    rows.add(new Entry(name,row.getRowNum()+1,region,district.isBlank()?defaultDistrict:district,Map.copyOf(values),
                            null,contact.matches("[0-9]{8,15}")?contact:null));
                }
            }
            List<String> summary=List.of();
            if(selected.containsAll(List.of(ACTIVITY,FIND,UPDATE))) {
                var sheet=book.getSheet("활동자보고");
                var row=sheet==null ? null : sheet.getRow(1);
                if(row!=null && row.getCell(0)!=null && row.getCell(0).getCellType()==CellType.STRING) {
                    var members=row.getCell(1);
                    if(members==null || members.getCellType()==CellType.BLANK || members.getCellType()==CellType.STRING)
                        summary=List.of(row.getCell(0).getStringCellValue(),members==null?"":members.getStringCellValue());
                }
            }
            return new Data(day,List.copyOf(rows),summary,reported);
        } catch(ApiException e) { throw e; }
        catch(Exception e) { throw invalid("엑셀 파일을 읽을 수 없습니다. SMOA 일보 정리본 또는 활동기록 양식을 확인하세요."); }
    }
    private static String normalizeCellDate(String value) {
        var parts=CELL_DATE.matcher(value);
        if(!parts.matches())return value;
        try {return LocalDate.of(Integer.parseInt(parts.group(1)),Integer.parseInt(parts.group(2)),Integer.parseInt(parts.group(3))).toString();}
        catch(java.time.DateTimeException ex) {throw invalid("일보 시트에 기록된 날짜를 확인하세요.");}
    }
    static List<String> columns(String name) { return switch(name) {case ACTIVITY->ACT; case FIND->FINDING;case UPDATE->UPDATES;case TIMES->TIME;default->throw invalid("시트를 확인하세요.");}; }
    private static String cell(Cell c,String header,XSSFWorkbook wb) {
        if(c==null) return "";
        if(c.getCellType()==CellType.BLANK) {
            if("연락처".equals(header) && FIND.equals(c.getSheet().getSheetName())) {
                var note=c.getCellComment();
                if(note!=null && "SMOA".equals(note.getAuthor()) && note.getString()!=null) {
                    String suffix=note.getString().getString();
                    if(suffix.matches("끝 네 자리 [0-9]{4}")) return suffix;
                }
            }
            return "";
        }
        if(c.getCellType()==CellType.STRING) return c.getStringCellValue().strip();
        if(c.getCellType()!=CellType.NUMERIC) throw invalid("입력 시트의 수식·오류 셀을 값으로 바꿔 주세요.");
        double n=c.getNumericCellValue();
        if(DATES.contains(header) && n>0 && n<2958466) return DateUtil.getLocalDateTime(n,wb.isDate1904()).toLocalDate().toString();
        if(header.equals("찾기시간") && n>=0 && n<24 && !DateUtil.isCellDateFormatted(c)) {
            long minute=Math.round(n*60);
            if(minute<1440)return String.format(java.util.Locale.ROOT,"%02d:%02d",minute/60,minute%60);
        }
        if((header.equals("시작시간") || header.equals("종료시간") || header.equals("찾기시간")) && n>=0 && n<1)
            return DateUtil.getLocalDateTime(n).toLocalTime().format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"));
        return java.math.BigDecimal.valueOf(n).stripTrailingZeros().toPlainString();
    }

    public static byte[] write(Data data, boolean times) throws IOException {
        try(var book=new XSSFWorkbook(); var out=new ByteArrayOutputStream()) {
            var dateStyle=book.createCellStyle(); dateStyle.setDataFormat(book.createDataFormat().getFormat("yyyy-mm-dd"));
            var heading=book.createCellStyle(); var font=book.createFont(); font.setBold(true); font.setFontName("맑은 고딕"); heading.setFont(font);
            heading.setWrapText(true);
            heading.setVerticalAlignment(org.apache.poi.ss.usermodel.VerticalAlignment.CENTER);
            if (times) {
                font.setFontName("맑은 고딕");
                font.setColor(org.apache.poi.ss.usermodel.IndexedColors.WHITE.getIndex());
                heading.setFillForegroundColor(new org.apache.poi.xssf.usermodel.XSSFColor(
                        new byte[]{0x19, 0x4B, 0x3B}, null));
                heading.setFillPattern(org.apache.poi.ss.usermodel.FillPatternType.SOLID_FOREGROUND);
            }
            var byDate=new LinkedHashMap<String,String>(); var byContact=new LinkedHashMap<String,String>();
            for(String name:times?List.of(TIMES):List.of(ACTIVITY,FIND,UPDATE)) {
                var sheet=book.createSheet(name); var headers=columns(name); var title=sheet.createRow(0);
                if(!times)title.setHeightInPoints(31);
                for(int c=0;c<headers.size();c++){
                    var cell=title.createCell(c);cell.setCellValue(headers.get(c));cell.setCellStyle(heading);
                    int width=times?20:name.equals(ACTIVITY)?List.of(12,16,7,14,13).get(c):c<2?23:headers.get(c).equals("탈락사유")?22:14;
                    sheet.setColumnWidth(c,width*256);
                }
                sheet.createFreezePane(0,1);
                for(var item:data.rows()) if(name.equals(item.sheet())) {
                    var row=sheet.createRow(sheet.getLastRowNum()+1);
                    for(int c=0;c<headers.size();c++) {
                        String label=headers.get(c), value=item.get(label);
                        if(value.isBlank()) continue;
                        var cell=row.createCell(c);
                        if(DATES.contains(label)) {
                            try {cell.setCellValue(LocalDate.parse(value));cell.setCellStyle(dateStyle);}
                            catch(DateTimeParseException e){throw invalid(label+" 날짜를 확인하세요.");}
                        } else if((label.equals("반") || label.equals("나이") || label.equals("활동여부")) && value.matches("[0-9]{1,4}"))
                            cell.setCellValue(Integer.parseInt(value));
                        else if(label.equals("찾기시간") && value.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]"))
                            cell.setCellValue(Integer.parseInt(value.substring(0,2))+Integer.parseInt(value.substring(3))/60.0);
                        else if(label.equals("연락처")) {
                            String digits=value.matches("끝 네 자리 [0-9]{4}") ? value.substring(value.length()-4) : phone(value);
                            if(digits.length()>=4) {
                                String suffix="끝 네 자리 "+digits.substring(digits.length()-4);
                                if(name.equals(FIND)) addContactNote(cell,suffix);
                                else cell.setCellValue(suffix);
                            }
                        } else cell.setCellValue(PhoneMasker.mask(value).text());
                    }
                    if(name.equals(UPDATE)) {
                        putDistrict(byDate,identity(PhoneMasker.mask(item.get("대상자")).text(),PhoneMasker.mask(item.get("인도자")).text(),item.get("찾B")),item.district());
                        putDistrict(byContact,identity(PhoneMasker.mask(item.get("대상자")).text(),PhoneMasker.mask(item.get("인도자")).text(),""),item.district());
                    }
                }
                if (times) {
                    sheet.setColumnHidden(headers.indexOf("회차ID"), true);
                    sheet.setAutoFilter(new org.apache.poi.ss.util.CellRangeAddress(0, sheet.getLastRowNum(), 0, headers.size() - 1));
                } else sheet.setAutoFilter(new org.apache.poi.ss.util.CellRangeAddress(0,0,0,headers.size()-1));
            }
            if(!times) {
                var summary=book.createSheet("활동자보고");var header=summary.createRow(0);
                header.createCell(0).setCellValue("요약보고");header.createCell(1).setCellValue("활동자");
                var active=data.rows().stream().filter(e->e.sheet().equals(ACTIVITY) && !e.get("활동여부").equals("4")).toList();
                var report=summary.createRow(1);
                report.createCell(0).setCellValue(data.date().getMonthValue()+"/"+data.date().getDayOfMonth()+" ("+"월화수목금토일".charAt(data.date().getDayOfWeek().getValue()-1)+") 전도 일일 보고 현황\n- 활동자수 "+active.size()+"명");
                var lines=active.stream().collect(java.util.stream.Collectors.groupingBy(Entry::district,LinkedHashMap::new,java.util.stream.Collectors.mapping(e->PhoneMasker.mask(e.get("이름")).text(),java.util.stream.Collectors.joining(", "))));
                report.createCell(1).setCellValue(lines.entrySet().stream().map(e->e.getKey()+" "+e.getValue()).collect(java.util.stream.Collectors.joining("\n")));
                if(data.summary()!=null && data.summary().size()==2) {
                    for(int i=0;i<2;i++) report.getCell(i).setCellValue(PhoneMasker.mask(data.summary().get(i)).text());
                }
                var wrap=book.createCellStyle();wrap.setWrapText(true);report.getCell(0).setCellStyle(wrap);report.getCell(1).setCellStyle(wrap);
                header.getCell(0).setCellStyle(heading);header.getCell(1).setCellStyle(heading);
                summary.setColumnWidth(0,(int)(46.664*256));summary.setColumnWidth(1,(int)(52.5*256));
                report.setHeightInPoints(Math.min(409,Math.max(58,17*(report.getCell(1).getStringCellValue().lines().count()+1))));
                var meta=new LinkedHashMap<String,Object>();meta.put("format",FORMAT);meta.put("date",data.date().toString());
                meta.put("activityDistricts",data.activityDistricts()!=null ? data.activityDistricts() :
                        data.rows().stream().filter(e->e.sheet().equals(ACTIVITY)).map(Entry::district).distinct().toList());
                meta.put("updateDistricts",byDate);meta.put("updateDistrictsByContact",byContact);
                book.getProperties().getCoreProperties().setDescription(JSON.writeValueAsString(meta));
            }
            book.write(out);return out.toByteArray();
        }
    }
    // The desktop new-target importer accepts an empty contact or a complete phone number.
    private static void addContactNote(Cell cell,String suffix) {
        var helper=cell.getSheet().getWorkbook().getCreationHelper();
        var anchor=helper.createClientAnchor();
        anchor.setCol1(cell.getColumnIndex());anchor.setCol2(cell.getColumnIndex()+2);
        anchor.setRow1(cell.getRowIndex());anchor.setRow2(cell.getRowIndex()+2);
        var note=cell.getSheet().createDrawingPatriarch().createCellComment(anchor);
        note.setString(helper.createRichTextString(suffix));note.setAuthor("SMOA");
        cell.setCellComment(note);
    }
    private static void putDistrict(Map<String,String> map,String id,String district) {
        if(map.containsKey(id) && !Objects.equals(map.get(id),district)) map.put(id,null); else map.put(id,district);
    }
}
