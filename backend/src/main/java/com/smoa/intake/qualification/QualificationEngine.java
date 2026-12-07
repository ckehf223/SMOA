package com.smoa.intake.qualification;

import java.text.Normalizer;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Pattern;
import com.smoa.intake.qualification.QualificationRules.*;

/** Deterministic recommendations only. Unknown evidence never silently passes. No network or AI calls. */
public final class QualificationEngine {
    private QualificationEngine() {}
    public static Result evaluate(QualificationRules rules,Facts facts,LocalDate date) {
        return evaluate(rules,facts,date,date);
    }
    public static Result evaluate(QualificationRules rules,Facts facts,LocalDate date,LocalDate evidenceDate) {
        var checks=new ArrayList<Check>();var sessions=new ArrayList<String>();
        Integer age=koreanAge(facts.birthAnswer(),date);
        var band=rules.ages().stream().filter(a->a.year()==date.getYear()).findFirst().orElse(null);
        checks.add(new Check("AGE",band==null||age==null?"UNKNOWN":age>=band.minimum()&&age<=band.maximum()?"PASS":"FAIL",
                "한국나이",band==null?"해당 연도의 나이 기준이 없습니다.":age==null?"생년 또는 한국나이를 확인해 주세요.":
                "신청일 기준 한국나이 "+age+"세 · 기준 "+band.minimum()+"~"+band.maximum()+"세"));
        String role=normalize(facts.occupation()),field=normalize(facts.field());
        boolean student=role.contains("학생"),worker=role.contains("직장")||role.contains("회사원");
        var blocked=student?rules.blockedStudentFields():worker?rules.blockedJobs():
                java.util.stream.Stream.concat(rules.blockedStudentFields().stream(),rules.blockedJobs().stream()).distinct().toList();
        String match=blocked.stream().filter(term->matches(field,normalize(term))).findFirst().orElse(null);
        var allowed=student?rules.allowedStudentFields():rules.allowedJobs();
        String profession=match!=null?"FAIL":field.isEmpty()||(!student&&!worker)?"UNKNOWN":
                allowed.isEmpty()||allowed.stream().anyMatch(term->matches(field,normalize(term)))?"PASS":"UNKNOWN";
        checks.add(new Check("FIELD",profession,student?"학생 전공":"직업·분야",match!=null?"제외 목록과 일치: "+match:
                profession.equals("PASS")?"등록된 제외 조건에 해당하지 않습니다.":"직종과 전공·직업의 허용 여부를 확인해 주세요."));
        Map<String,Boolean> available=availability(facts.availability());
        if(facts.slots()!=null)for(var e:facts.slots().entrySet())if(QualificationRules.SLOTS.contains(e.getKey()))available.put(e.getKey(),e.getValue());
        TravelProfile travel=travelProfile(rules,facts);
        boolean estimated=travel!=null&&travel.estimated(),approved=travel!=null&&travel.approved();
        boolean fresh=travel!=null&&travel.checkedAt()!=null&&!travel.checkedAt().isAfter(evidenceDate)
                &&(estimated||approved||!travel.checkedAt().plusDays(rules.travelValidityDays()).isBefore(evidenceDate));
        checks.add(new Check("TRAVEL_SOURCE",fresh?"PASS":"UNKNOWN","이동시간 근거",
                !fresh?"이동시간 기준 자료를 연결할 수 없습니다.":approved?
                    "지도 지정 생활권 · 이동 조건 통과 · "+travel.label()+" · "+travel.basis().version()+" · "+travel.basis().path():estimated?
                    "공개자료 기반 예상 · "+travel.label()+" · "+travel.basis().version()+" · 경로 "+travel.basis().path()+" · "+travel.basis().notes():
                    "지도 확인 자료 · "+travel.label()+" · "+travel.checkedAt()));
        for(var day:List.of("MON","WED","FRI")) {
            String label=Map.of("MON","월요일","WED","수요일","FRI","금요일").get(day);
            boolean pass=false,unknown=false;var detail=new ArrayList<String>();
            for(var suffix:List.of("AM","PM")) {
                String slot=day+"_"+suffix;Boolean yes=available.get(slot);
                Integer minutes=fresh?travel.samples().stream().filter(s->slot.equals(s.slot())).map(TravelSample::minutes)
                        .max(Integer::compareTo).orElse(null):null;
                String session=suffix.equals("AM")?"오전 10:30~13:00":"저녁 19:30~21:00";
                boolean over=minutes!=null&&minutes>rules.maxTravelMinutes();
                boolean routeFails=over&&!estimated;
                if(Boolean.TRUE.equals(yes)&&fresh&&(approved||minutes!=null&&!over)){pass=true;sessions.add(label+" "+session);}
                else if(!Boolean.FALSE.equals(yes)&&!routeFails)unknown=true;
                detail.add(session+": "+(yes==null?"시간 미확인":yes?"시간 가능":"시간 불가")+" / "+
                        (fresh&&approved?"지도 지정 이동 조건 통과":minutes==null?"이동시간 미확인":estimated?"대략 예상 "+minutes+"분"+(over?" · 기준 초과 예상, 다른 교통편 확인 필요":""):minutes+"분"));
            }
            checks.add(new Check(day,pass?"PASS":unknown?"UNKNOWN":"FAIL",label+" 참여·이동",String.join(" · ",detail)));
        }
        String decision=checks.stream().anyMatch(c->c.verdict().equals("FAIL"))?"X":
                checks.stream().anyMatch(c->c.verdict().equals("UNKNOWN"))?"REVIEW":"O";
        return new Result(decision,age,List.copyOf(checks),List.copyOf(sessions),rules.revision(),date);
    }
    public static Integer koreanAge(String raw,LocalDate date) {
        String s=Normalizer.normalize(Objects.toString(raw,""),Normalizer.Form.NFKC).strip();
        if(s.isEmpty()||s.contains("만"))return null;
        var born=Pattern.compile("^(19[0-9]{2}|20[0-9]{2})(?:년(?:생)?)?$").matcher(s.replaceAll("\\s+",""));
        if(born.matches()){int n=date.getYear()-Integer.parseInt(born.group(1))+1;return n>=1&&n<=120?n:null;}
        var parts=Pattern.compile("^([0-9]{2}|[0-9]{4})[ ./년-]+([0-9]{1,2})[ ./월-]+([0-9]{1,2})[.일]?$").matcher(s);
        try {
            LocalDate birthday=null;
            if(s.matches("[0-9]{8}"))birthday=LocalDate.parse(s,java.time.format.DateTimeFormatter.BASIC_ISO_DATE);
            else if(parts.matches()) {
                int y=Integer.parseInt(parts.group(1));if(parts.group(1).length()==2){y+=2000;if(y>date.getYear())y-=100;}
                birthday=LocalDate.of(y,Integer.parseInt(parts.group(2)),Integer.parseInt(parts.group(3)));
            }
            if(birthday!=null){int n=date.getYear()-birthday.getYear()+1;return !birthday.isAfter(date)&&n>=1&&n<=120?n:null;}
        }catch(java.time.DateTimeException ignored){return null;}
        var direct=Pattern.compile("^(?:한국\\s*나이\\s*)?([1-9][0-9]{1,2})\\s*[세살]?$").matcher(s);
        if(direct.matches()){int n=Integer.parseInt(direct.group(1));return n<=120?n:null;}
        return null;
    }
    static String normalize(String s) {return Normalizer.normalize(Objects.toString(s,""),Normalizer.Form.NFKC)
            .toLowerCase(java.util.Locale.ROOT).replaceAll("[\\s\\p{Punct}]","");}
    private static boolean matches(String value,String term) {
        if(term.equals("의사"))return value.equals(term)||value.matches(".*(?:전문의|의사직|의사근무).*" );
        if(term.isEmpty())return false;
        if(term.equals("연기"))return value.equals(term)||value.matches(".*연기(?:과|학|전공|자|배우).*" );
        return value.contains(term);
    }
    static Map<String,Boolean> availability(String raw) {
        var out=new HashMap<String,Boolean>();String text=Objects.toString(raw,"").replaceAll("\\s+","");
        if(Pattern.compile("불가|불가능|어렵|어려|못|미정|조율|안됨|안돼|안되|않|확인필요|격주|제외|가끔|일부|주[12]회|중에서").matcher(text).find())return out;
        var am=Pattern.compile("10[:시]30분?(?:~|-|부터)(?:13[:시]00분?|13시|오후1시)");
        var pm=Pattern.compile("(?:19[:시]30분?|(?:저녁|오후)7[:시]30분?)(?:~|-|부터)(?:21[:시]00분?|21시|(?:저녁|오후)9시)");
        var a=am.matcher(text);var p=pm.matcher(text);boolean hasA=a.find(),hasP=p.find();
        int first=Math.min(hasA?a.start():Integer.MAX_VALUE,hasP?p.start():Integer.MAX_VALUE);
        String prefix=first==Integer.MAX_VALUE?"":text.substring(0,first);
        if(prefix.contains("월")&&prefix.contains("수")&&prefix.contains("금")
                &&!Pattern.compile("[월화수목금토일]").matcher(text.substring(first)).find()) {
            for(String day:List.of("MON","WED","FRI")){if(hasA)out.put(day+"_AM",true);if(hasP)out.put(day+"_PM",true);}
            return out;
        }
        var chunks=Pattern.compile("([월수금])(?:요일)?([^월수금]*)").matcher(text);
        while(chunks.find()) {
            String day=Map.of("월","MON","수","WED","금","FRI").get(chunks.group(1)),part=chunks.group(2);
            if(am.matcher(part).find())out.put(day+"_AM",true);if(pm.matcher(part).find())out.put(day+"_PM",true);
        }
        return out;
    }
    static TravelProfile travelProfile(QualificationRules rules,Facts facts) {
        // Map-approved living areas take precedence over calculated/observed times.
        // A reviewer can explicitly leave location unconfirmed.
        if(!"__unknown__".equals(facts.travelProfileId())) {
            var approved=matchProfile(rules.travelProfiles().stream().filter(TravelProfile::approved).toList(),facts.residence());
            String raw=normalize(facts.residence());
            var exactStations=rules.travelProfiles().stream().filter(p->p.estimated()&&"STATION".equals(p.basis().scope())
                    &&(raw.equals(normalize(p.basis().station()))||raw.equals(normalize(p.basis().station())+"역"))).toList();
            if(approved!=null&&(exactStations.isEmpty()||exactStations.stream().anyMatch(p->
                    "STATION".equals(approved.basis().scope())?p.basis().station().equals(approved.basis().station()):
                    !p.basis().locality().isBlank()&&normalize(approved.basis().locality()).contains(normalize(p.basis().locality())))))return approved;
        }
        if(facts.travelProfileId()!=null&&!facts.travelProfileId().isBlank())return rules.travelProfiles().stream()
                .filter(t->t.id().equals(facts.travelProfileId())).findFirst().orElse(null);
        return matchProfile(rules.travelProfiles().stream().filter(p->!p.approved()).toList(),facts.residence());
    }
    private static TravelProfile matchProfile(List<TravelProfile> profiles,String raw) {
        String residence=normalize(raw).replaceFirst("^(?:(?:현재|지금|거주지(?:는|가)?|주소(?:는|가)?|사는곳(?:은)?|집(?:은|이)?))+","").replaceAll("제([0-9]+)동","$1동")
                .replaceAll("제[일이삼사오육칠팔구십]+동","동")
                .replaceAll("([가-힣]+)[1-9][0-9]*동","$1동");
        boolean outsideCapital=Pattern.compile("^(부산|대구|광주|대전|울산|세종|강원|충청|전라|경상|제주)").matcher(residence).find();int best=0;TravelProfile selected=null;boolean conflict=false;
        for(var profile:profiles)for(String alias:profile.aliases()) {
            String key=normalize(alias);boolean automatic=profile.estimated()||profile.approved();
            if(key.length()<2||!residence.contains(key)||outsideCapital&&automatic)continue;
            int at=residence.indexOf(key);
            if(automatic&&at>0){String prefix=shortRegion(residence.substring(0,at));
                if(prefix.length()<2||!shortRegion(profile.basis().locality()).contains(prefix))continue;}
            String location=automatic?residence.replace(key,""):residence;
            if(automatic&&"STATION".equals(profile.basis().scope()))
                location=location.replace(normalize(profile.basis().station())+"역","").replace(normalize(profile.basis().station()),"");
            if(automatic&&!localityMatches(location,profile.basis().locality()))continue;
            if(automatic&&!looseAliasMatches(residence,key))continue;
            if(profile.estimated()&&"STATION".equals(profile.basis().scope())&&!alias.endsWith("역")
                    &&List.of("서울","인천","수원","부천","의정부","양평","광명","평택","천안","오산","안양").contains(key))continue;
            if(automatic&&Pattern.compile("버스|차로|차량|택시|[0-9]+(?:분|km|킬로)").matcher(residence).find())continue;
            if(key.length()>best){best=key.length();selected=profile;conflict=false;}
            else if(key.length()==best&&selected!=null&&!selected.id().equals(profile.id())) {
                if(selected.approved()&&profile.approved())continue;
                if(selected.estimated()&&!profile.estimated()){selected=profile;conflict=false;}
                else if(selected.estimated()==profile.estimated())conflict=true;
            }
        }
        return conflict?null:selected;
    }
    private static boolean looseAliasMatches(String residence,String key) {
        if(key.matches(".*[동시구역가읍면]$")||residence.endsWith(key))return true;
        return Pattern.compile(Pattern.quote(key)+"(?:동|역|근처|인근|부근|근방|주변|일대|쪽|거주|살|에살|에서살|이에요|이예요|에요|예요|입니다|[일이삼사오육칠팔구십]+동)")
                .matcher(residence).find();
    }
    private static String shortRegion(String value){return normalize(value).replace("특별시","").replace("광역시","")
            .replace("서울시","서울").replace("경기도","경기").replace("인천시","인천");}
    private static boolean localityMatches(String residence,String locality) {
        String area=normalize(locality);
        String rest=residence.replaceFirst("^(?:서울(?:특별시|시)?|인천(?:광역시|시)?|경기(?:도)?)","");
        var administrative=Pattern.compile("^([가-힣]{1,8}?(?:시|군|구))").matcher(rest);
        if(administrative.find()&&!area.contains(administrative.group(1)))return false;
        for(String city:List.of("고양","하남","구리","남양주","성남","수원","부천","광명","안양","용인","의정부","양주","과천","안산","시흥","김포","파주"))
            if(rest.startsWith(city)&&!area.contains(city))return false;
        for(String province:List.of("서울","인천","경기","부산","대구","광주","대전","울산","세종","강원","충청","전라","경상","제주"))
            if(residence.startsWith(province)&&!area.startsWith(province))return false;
        for(String district:List.of("강동구","송파구","광진구","성동구","강남구","서초구","중랑구","동대문구","성북구","노원구","도봉구","강북구","마포구","종로구","서대문구","은평구","강서구","양천구","구로구","금천구","영등포구","동작구","관악구","용산구"))
            if(residence.contains(district)&&!area.contains(district))return false;
        return true;
    }
}
