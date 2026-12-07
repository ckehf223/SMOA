package com.smoa.intake.qualification;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.regex.Pattern;

/** Small, explicit free-answer conventions; unrecognised current parts remain reviewable. */
final class QualificationFieldText {
    private QualificationFieldText() {}
    record Part(String text,String kind) {}
    private static final Pattern SCHOOL=Pattern.compile("[가-힣a-zA-Z0-9]+?(?:대학교|대학|대)(?=\\s|[,:/;+()\\[\\]]|$|[가-힣a-zA-Z0-9]+(?:학과|공과|전공|학부))");
    private static final List<String> COLLEGE_NAMES=List.of("의대","의과대학","치대","한의대","간호대","간호대학","음대","음악대학","미대","미술대학","체대","체육대학","예대","예술대학","공대","공과대학","상대","상경대학","경영대학","사범대","사범대학","법대","법과대학");
    private static final Pattern CURRENT_STATUS=Pattern.compile("취준생|취준|취업준비생|구직자|구직중|(?<![가-힣a-zA-Z0-9])무직|휴학생|휴학중|재학중|사무직|회사원|알바중|아르바이트중|근무중");
    private static final Pattern JOBLESS_STATUS=Pattern.compile("취준생|취준|취업준비생|취업준비중|구직자|구직중|(?<![가-힣a-zA-Z0-9])무직|휴학생|휴학중|재학중");
    private static final Pattern FUTURE=Pattern.compile("희망(?:직무|직종|분야)?|지망|취업목표|목표직무|진학목표|(?<!취업)준비중");
    static List<Part> parts(String occupation,String field) {
        String role=plain(occupation);var out=new ArrayList<Part>();
        // The form category is context. A specific status/job in that box is evidence too.
        if(!role.isBlank()&&!List.of("학생","직장인","기타","대학생","직장","회사").contains(role))add(out,role,role);
        for(String raw:plain(field).split("[,/;+&\\n\\r]+|\\s+(?:및|그리고|겸)\\s+"))add(out,raw,role);
        return List.copyOf(out);
    }
    private static void add(List<Part> out,String raw,String role) {
        String text=raw.replaceAll("\\([^)]*(?:아님|아니|아닙|미해당)[^)]*\\)"," ")
                .replaceFirst("^(?:전공|학과|직업|직종|분야|직무)\\s*[:：]\\s*","").strip();
        text=schools(text);
        // Completed degrees, previous occupations and aspirations do not describe current work.
        if(text.matches("^(?:전직|이전직장|예전직업|과거직업).*"))return;
        text=text.replaceFirst("^.*?(?:졸업|중퇴|퇴사|였고|이었고)\\s*(?:후|하고|해서|한뒤|현재|지금)?\\s*","")
                .replaceFirst("^.*?(?:아님|아니고|아닙니다|빼고)\\s*","");
        var future=FUTURE.matcher(text);
        if(future.find()) {
            String before=text.substring(0,future.start()),after=text.substring(future.end()).replaceFirst("^(?:중|입니다|이고|이고요|하는중|중이며|이며|인|으로|하는)\\s*","");
            var current=JOBLESS_STATUS.matcher(after);var explicit=Pattern.compile("현재|지금").matcher(after);
            after=explicit.find()?after.substring(explicit.end()):current.find()?after.substring(current.start()):"";
            // A target such as 사무직 must not replace the current 취준/구직 status.
            var jobless=JOBLESS_STATUS.matcher(before);int keep=-1;while(jobless.find())keep=jobless.end();
            if(keep<0){var status=CURRENT_STATUS.matcher(before);while(status.find())
                if(status.end()<before.stripTrailing().length())keep=status.end();}
            if(keep>=0)before=before.substring(0,keep);
            else before=before.replaceFirst("(?:\\S+\\s*)$","");
            text=(before+" "+after).strip();
        }
        text=text.replaceAll("[()\\[\\]{}]"," ").replaceAll("(?:복수|이중|부)전공\\s*[:：]?"," ")
                .replaceFirst("^(?:현재|지금)\\s*","").replaceAll("\\s+"," ").strip();
        if(text.isBlank()||text.matches("(?:전공|학과|학생|대학교|대학|졸업생|재학생|직장인|기타|없음|모름|미정)"))return;
        boolean academic=Pattern.compile("학과|전공|재학|학부|컴공과|공대|사범대|문과|이과").matcher(text).find();
        boolean working=Pattern.compile("알바|아르바이트|파트타임|파트타이머|사무직|디자이너|개발자|직장|회사원|직원|근무|종사|강사|교사|취준|구직|프리랜서").matcher(text).find();
        String kind=academic&&working?"ANY":academic?"STUDENT":working?"WORKER":
                role.matches(".*(?:학생|대학|학부|재학|휴학|석사|박사).*")?"STUDENT":
                List.of("직장인","직장","회사원","회사").contains(role)?"WORKER":"ANY";
        out.add(new Part(text,kind));
    }
    private static String schools(String raw) {
        var matcher=SCHOOL.matcher(raw);StringBuilder out=new StringBuilder();
        while(matcher.find())matcher.appendReplacement(out,java.util.regex.Matcher.quoteReplacement(COLLEGE_NAMES.contains(matcher.group())?matcher.group():" "));
        matcher.appendTail(out);return out.toString();
    }
    private static String plain(String value){return Normalizer.normalize(Objects.toString(value,""),Normalizer.Form.NFKC).strip();}
}
