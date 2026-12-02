package com.smoa.imports;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import jakarta.servlet.http.HttpSession;
import org.springframework.context.annotation.Profile;
import org.springframework.http.*;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.util.WebUtils;
import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyWorkbookImport;
import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local","prod"})
@RequestMapping("/api/programs/daily")
public class DailyWorkbookController {
    private static final String PENDING=DailyWorkbookController.class.getName()+".pending";
    private static final MediaType XLSX=MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    private final DailyWorkbookImport importer;
    public DailyWorkbookController(DailyWorkbookImport importer){this.importer=importer;}
    public record Export(String region,DailySheets.Data data,boolean time) {}
    public record ConversionRequest(String region,LocalDate date,List<String> districts,Set<String> targetNames) {}
    public record Confirmation(String token) {}
    public record Preview(String token,DailyWorkbookImport.View result) {}
    private record Pending(String token,String region,DailySheets.Data data,DailyWorkbookImport.View expected,Instant expires,boolean applied) {}

    @GetMapping("/workbook/roster")
    public List<DailyWorkbookImport.Member> roster(@RequestParam String region,@RequestParam LocalDate date) {
        return importer.members(CurrentAccount.require(),date,region);
    }
    @GetMapping("/workbook/context")
    public java.util.Map<String,Object> context(@RequestParam String region,@RequestParam LocalDate date,@RequestParam List<String> districts) {
        return importer.conversionContext(CurrentAccount.require(),date,region,districts,null);
    }
    @PostMapping("/workbook/context")
    public java.util.Map<String,Object> context(@RequestBody ConversionRequest request) {
        if(request.targetNames()==null) throw DailySheets.invalid("일보 대상자 목록을 확인하세요.");
        return importer.conversionContext(CurrentAccount.require(),request.date(),request.region(),request.districts(),request.targetNames());
    }
    @PostMapping("/export/clean.xlsx")
    public ResponseEntity<byte[]> clean(@RequestBody Export request) throws IOException {
        importer.validateExport(CurrentAccount.require(),request.data(),request.region(),request.time());
        return download(DailySheets.write(request.data(),request.time()),(request.time()?"활동기록-":"일보분석-")+request.data().date()+".xlsx");
    }
    @PostMapping(value="/workbook/inspect",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public DailySheets.Inspection inspect(@RequestPart("file") MultipartFile file) throws IOException {
        if(file.isEmpty() || file.getSize()>15*1024*1024)throw DailySheets.invalid("15MB 이하의 일보 정리본을 선택하세요.");
        return DailySheets.inspect(file.getBytes(),file.getOriginalFilename());
    }
    @PostMapping(value="/export/cumulative.xlsx",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> cumulative(@RequestPart(value="file",required=false) MultipartFile file,@RequestPart("report") Export request,
            @RequestParam(defaultValue="") String password,@RequestParam(defaultValue="false") boolean pair) throws IOException {
        return cumulativeDownload(file,password,request.region(),request.data(),false,pair);
    }
    @PostMapping(value="/export/from-clean.xlsx",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> cumulativeFromClean(@RequestPart("clean") MultipartFile clean,
            @RequestPart(value="file",required=false) MultipartFile base,@RequestParam(defaultValue="") String password,
            @RequestParam LocalDate date,@RequestParam String region,@RequestParam(defaultValue="") String district,
            @RequestParam Set<String> sheets,@RequestParam(defaultValue="false") boolean pair) throws IOException {
        if(clean.isEmpty() || clean.getSize()>15*1024*1024)throw DailySheets.invalid("15MB 이하의 일보 정리본을 선택하세요.");
        return cumulativeDownload(base,password,region,DailySheets.read(clean.getBytes(),date,sheets,district,clean.getOriginalFilename()),true,pair);
    }
    private ResponseEntity<?> cumulativeDownload(MultipartFile base,String password,String region,DailySheets.Data data,boolean fromClean,boolean pair) throws IOException {
        if(base!=null && (base.isEmpty()||base.getSize()>15*1024*1024))throw DailySheets.invalid("15MB 이하의 누적 엑셀을 선택하세요.");
        byte[] cumulative=importer.cumulative(CurrentAccount.require(),region,data,base==null?null:base.getBytes(),password,fromClean);
        String filename="누적-"+data.date()+".xlsx";
        if(!pair) return download(cumulative,filename);
        byte[] clean=DailySheets.write(data,false);
        var files=new LinkedMultiValueMap<String,HttpEntity<byte[]>>();
        files.add("cumulative",filePart("cumulative",filename,cumulative));
        files.add("clean",filePart("clean","일보분석-"+data.date()+".xlsx",clean));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.MULTIPART_FORM_DATA).body(files);
    }
    private static HttpEntity<byte[]> filePart(String field,String filename,byte[] bytes) {
        var headers=new HttpHeaders();
        headers.setContentDispositionFormData(field,filename);
        headers.setContentType(XLSX);
        headers.setContentLength(bytes.length);
        return new HttpEntity<>(bytes,headers);
    }
    @PostMapping(value="/workbook/preview",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public Preview preview(HttpSession session,@RequestParam MultipartFile file,@RequestParam LocalDate date,
            @RequestParam String region,@RequestParam(defaultValue="") String district,@RequestParam Set<String> sheets) throws IOException {
        if(file.isEmpty()||file.getSize()>15*1024*1024)throw DailySheets.invalid("15MB 이하의 정리본 또는 활동기록 파일을 선택하세요.");
        var data=DailySheets.read(file.getBytes(),date,sheets,district,file.getOriginalFilename());
        return stage(session,region,data);
    }
    @PostMapping(value="/workbook/preview-text",consumes=MediaType.APPLICATION_JSON_VALUE)
    public Preview previewText(HttpSession session,@RequestBody Export request) {
        importer.validateExport(CurrentAccount.require(),request.data(),request.region(),request.time());
        return stage(session,request.region(),request.data());
    }
    private Preview stage(HttpSession session,String region,DailySheets.Data data) {
        synchronized(WebUtils.getSessionMutex(session)) {
            session.removeAttribute(PENDING);
            var view=importer.preview(CurrentAccount.require(),data,region);
            if(view.errors()!=0||view.changes()==0)return new Preview("",view);
            String token=UUID.randomUUID().toString();
            session.setAttribute(PENDING,new Pending(token,region,data,view,Instant.now().plus(Duration.ofMinutes(10)),false));
            return new Preview(token,view);
        }
    }
    @PostMapping("/workbook/apply")
    public DailyWorkbookImport.View apply(HttpSession session,@RequestBody Confirmation body) {
        synchronized(WebUtils.getSessionMutex(session)) {
            if(!(session.getAttribute(PENDING) instanceof Pending p) || body==null || !p.token.equals(body.token())
                    || Instant.now().isAfter(p.expires)) throw ApiException.conflict("IMPORT_EXPIRED","파일을 다시 미리보기 하세요.");
            if(p.applied)return p.expected;
            var result=importer.apply(CurrentAccount.require(),p.data,p.region,p.expected.version());
            session.setAttribute(PENDING,new Pending(p.token,p.region,null,result,p.expires,true));return result;
        }
    }
    private static ResponseEntity<byte[]> download(byte[] data,String filename) {
        return ResponseEntity.ok().contentType(XLSX).header(HttpHeaders.CONTENT_DISPOSITION,
                ContentDisposition.attachment().filename(filename,StandardCharsets.UTF_8).build().toString()).body(data);
    }
}
