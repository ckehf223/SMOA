package com.smoa.intake.qualification;

import java.text.Normalizer;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Objects;
import java.util.regex.Pattern;
import com.smoa.intake.qualification.QualificationRules.*;

/** Age and travel decide qualification. Field analysis is advisory. No network or AI calls. */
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
        var fieldCheck=fieldCheck(rules,facts,sessions);checks.add(fieldCheck);
        TravelProfile travel=travelProfile(rules,facts);
        boolean estimated=travel!=null&&travel.estimated(),approved=travel!=null&&travel.approved();
        boolean fresh=travel!=null&&travel.checkedAt()!=null&&!travel.checkedAt().isAfter(evidenceDate)
                &&(estimated||approved||!travel.checkedAt().plusDays(rules.travelValidityDays()).isBefore(evidenceDate));
        Integer minutes=fresh?travel.samples().stream().map(TravelSample::minutes).max(Integer::compareTo).orElse(null):null;
        String travelVerdict=!fresh?"UNKNOWN":approved?"PASS":minutes==null?"UNKNOWN":minutes<=rules.maxTravelMinutes()?"PASS":estimated?"UNKNOWN":"FAIL";
        checks.add(new Check("TRAVEL",travelVerdict,"거주지 · 연결 역 → 강동역",
            !fresh?"거주지를 연결할 수 없거나 이동시간 근거가 오래되었습니다. 관리자가 확인해 주세요.":approved?
            "지도 지정 이동 조건 통과 · 연결 역 "+travel.basis().station()+"역 · "+travel.label():
            (estimated?"공개자료 기반 대략 예상 ":"지도 확인 ")+minutes+"분 · 기준 "+rules.maxTravelMinutes()+"분 · "+travel.label()+
            (travel.basis()!=null?" · 연결 역 "+travel.basis().station()+"역 · 경로 "+travel.basis().path():"")+" · 집에서 출발 역까지 도보·버스 접근시간 제외"+
            (estimated&&minutes!=null&&minutes>rules.maxTravelMinutes()?" · 기준 초과 예상으로 관리자 검토":"")));
        // Keep FIELD evidence for review, but never let its opinion gate O/X/REVIEW or assignment.
        var deciding=checks.stream().filter(c->List.of("AGE","TRAVEL","CONFIG","DISABLED").contains(c.code())).toList();
        String decision=deciding.stream().anyMatch(c->c.verdict().equals("FAIL"))?"X":
                deciding.stream().anyMatch(c->c.verdict().equals("UNKNOWN"))?"REVIEW":"O";
        return new Result(decision,age,List.copyOf(checks),List.copyOf(sessions),rules.revision(),date);
    }
    public static Integer koreanAge(String raw,LocalDate date) {
        return com.smoa.intake.AgeAnswer.parse(raw,date).koreanAge();
    }
    private static Check fieldCheck(QualificationRules rules,Facts facts,List<String> sessions) {
        var parts=QualificationFieldText.parts(facts.occupation(),facts.field());
        boolean unknown=parts.isEmpty(),morning=true,evening=true,excluded=false;
        var selected=new LinkedHashMap<String,FieldProfile>();var notes=new ArrayList<String>();
        for(var part:parts) {
            String compact=normalize(part.text());
            var blocked=part.kind().equals("STUDENT")?rules.blockedStudentFields():part.kind().equals("WORKER")?rules.blockedJobs():
                    java.util.stream.Stream.concat(rules.blockedStudentFields().stream(),rules.blockedJobs().stream()).distinct().toList();
            String blockedWord=blocked.stream().filter(term->fieldAlias(part.text(),term)).findFirst().orElse(null);
            if(blockedWord!=null){excluded=true;notes.add("제외 목록과 일치: "+blockedWord);continue;}
            var candidates=new ArrayList<FieldMatch>();
            for(var p:rules.fieldProfiles()) {
                if(!part.kind().equals("ANY")&&!p.kind().equals("ANY")&&!p.kind().equals(part.kind()))continue;
                for(String alias:p.aliases()) {
                    if(!fieldAlias(part.text(),alias))continue;
                    String key=normalize(alias);int at=compact.indexOf(key);if(at>=0)candidates.add(new FieldMatch(p,at,at+key.length()));
                }
            }
            candidates.sort(Comparator.<FieldMatch>comparingInt(m->m.profile().priority()).reversed()
                    .thenComparing(Comparator.comparingInt(FieldMatch::length).reversed()));
            var winners=new ArrayList<FieldMatch>();boolean conflict=false;
            for(var candidate:candidates) {
                var overlaps=winners.stream().filter(candidate::overlaps).toList();
                if(overlaps.isEmpty())winners.add(candidate);
                else if(overlaps.stream().anyMatch(m->m.profile().priority()==candidate.profile().priority()&&m.length()==candidate.length()
                        &&!m.profile().tendency().equals(candidate.profile().tendency())))conflict=true;
            }
            if(winners.isEmpty()||conflict){unknown=true;notes.add(conflict?"같은 표현에 서로 다른 판정이 연결되어 검토가 필요합니다.":"현재 분야 중 등록 기준과 연결되지 않는 표현이 있습니다.");}
            var allowed=part.kind().equals("STUDENT")?rules.allowedStudentFields():rules.allowedJobs();
            if(!allowed.isEmpty()&&allowed.stream().noneMatch(term->fieldAlias(part.text(),term))){unknown=true;notes.add("추가 허용 목록과 일치하지 않는 현재 분야가 있습니다.");}
            for(var winner:winners) {
                var profile=winner.profile();selected.putIfAbsent(profile.id(),profile);
                switch(profile.tendency()) {
                    case "MORNING" -> evening=false;
                    case "EVENING" -> morning=false;
                    case "FLEXIBLE" -> { }
                    case "EXCLUDE" -> excluded=true;
                    default -> unknown=true;
                }
            }
        }
        if(!morning&&!evening){unknown=true;notes.add("여러 현재 분야의 예상 가능 시간대가 달라 관리자 검토가 필요합니다.");}
        boolean pass=!excluded&&!unknown;
        String label=excluded?"지정 제외":pass?morning&&evening?"오전·저녁 조정 가능성":morning?"오전 10:30~13:00 확보 가능성":"저녁 19:30~21:00 확보 가능성":
                selected.values().stream().anyMatch(p->p.tendency().equals("DIFFICULT"))?"고정 시간 확보 어려움 가능성 · 검토":"시간 확보 불명확 · 검토";
        if(pass)sessions.add(label);
        var reasons=new ArrayList<String>();reasons.add(label);
        selected.values().stream().limit(4).forEach(p->reasons.add(p.label()+": "+p.reason()));
        if(selected.size()>4)reasons.add("그 밖의 현재 분야 "+(selected.size()-4)+"개도 함께 반영");
        reasons.addAll(notes.stream().distinct().toList());
        reasons.add("학과·직종에서 추정한 결과이며 개인 일정 확인 결과가 아닙니다.");
        return new Check("FIELD",excluded?"FAIL":pass?"PASS":"UNKNOWN","학과·직종 참고 의견",String.join(" · ",reasons));
    }
    private record FieldMatch(FieldProfile profile,int from,int to) {
        int length(){return to-from;}
        boolean overlaps(FieldMatch other){return from<other.to&&other.from<to;}
    }
    private static boolean fieldAlias(String raw,String alias){
        String term=normalize(alias),value=normalize(raw);
        if(term.equals("무직"))return value.matches("(?:현재|지금)?무직(?:상태|중|입니다|구직중|취준중)?");
        if(term.equals("의사")&&Pattern.compile("(?:^|[\\s\\p{Punct}])의사(?:$|[\\s\\p{Punct}]|입니다|근무|직)")
                .matcher(Objects.toString(raw,"")).find())return true;
        if(term.matches("[a-z0-9]+"))return Pattern.compile("(?i)(?<![a-z0-9])"+Pattern.quote(term)+"(?![a-z0-9])")
                .matcher(Normalizer.normalize(Objects.toString(raw,""),Normalizer.Form.NFKC).replaceAll("[\\p{Punct}]","")).find();
        return matches(value,term);
    }
    static String normalize(String s) {return Normalizer.normalize(Objects.toString(s,""),Normalizer.Form.NFKC)
            .toLowerCase(java.util.Locale.ROOT).replaceAll("[\\s\\p{Punct}]","");}
    private static boolean matches(String value,String term) {
        if(term.equals("의사"))return value.equals(term)||value.matches(".*(?:전문의|의사직|의사근무).*" );
        if(term.isEmpty())return false;
        if(term.equals("연기"))return value.equals(term)||value.matches(".*연기(?:과|학|전공|자|배우).*" );
        return value.contains(term);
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
        var matched=matchProfile(rules.travelProfiles().stream().filter(p->!p.approved()).toList(),facts.residence());
        if(matched!=null&&matched.estimated()) {
            // Approve the connected physical station, never an entire district by its name alone.
            var marked=rules.travelProfiles().stream().filter(TravelProfile::approved)
                .filter(p->"STATION".equals(p.basis().scope())&&p.basis().station().equals(matched.basis().station())
                    &&localityMatches(matched.basis().locality(),p.basis().locality())).findFirst().orElse(null);
            if(marked!=null)return marked;
        }
        return matched;
    }
    private static TravelProfile matchProfile(List<TravelProfile> profiles,String raw) {
        String residence=normalize(raw).replaceFirst("^(?:(?:현재|지금|거주지(?:는|가)?|주소(?:는|가)?|사는곳(?:은)?|집(?:은|이)?))+","");
        // Administrative names such as 성수2가3동 and 잠실4동 carry real locality information.
        // Resolve them first; only fall back to a loose legal-dong spelling when unregistered.
        var exact=matchNormalizedProfiles(profiles,residence);
        if(exact!=null)return exact;
        // 홍제1동 contains 제 as part of its name, while 풍납제1동 uses it as a number prefix.
        String numbered=residence.replaceAll("제([0-9]+)동","$1동").replaceAll("제[일이삼사오육칠팔구십]+동","동");
        if(!numbered.equals(residence)){exact=matchNormalizedProfiles(profiles,numbered);if(exact!=null)return exact;}
        String loose=numbered.replaceAll("([가-힣]+)[1-9][0-9]*동","$1동");
        return loose.equals(residence)?null:matchNormalizedProfiles(profiles,loose);
    }
    private static TravelProfile matchNormalizedProfiles(List<TravelProfile> profiles,String residence) {
        boolean outsideCapital=Pattern.compile("^(부산|대구|광주|대전|울산|세종|강원|충청|전라|경상|제주)").matcher(residence).find();int best=0;TravelProfile selected=null;boolean conflict=false;
        for(var profile:profiles)for(String alias:profile.aliases()) {
            String key=normalize(alias);boolean automatic=profile.estimated()||profile.approved();
            if(key.length()<2||!residence.contains(key)||outsideCapital&&automatic)continue;
            int at=residence.indexOf(key);
            if(automatic&&at>0){String prefix=shortRegion(residence.substring(0,at));
                if(prefix.length()<2||!regionPrefixMatches(prefix,profile.basis().locality()))continue;}
            String location=automatic?residence.replace(key,""):residence;
            // A city/district estimate must not erase a more specific, unmatched neighbourhood.
            if(automatic&&"AREA".equals(profile.basis().scope())
                    &&Pattern.compile("[가-힣0-9]+(?:동|읍|면)").matcher(location).find())continue;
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
                else if(selected.estimated()&&profile.estimated()&&sameStation(selected,profile)) {
                    if("STATION".equals(profile.basis().scope()))selected=profile;
                }
                else if(selected.estimated()==profile.estimated())conflict=true;
            }
        }
        return conflict?null:selected;
    }
    private static boolean sameStation(TravelProfile a,TravelProfile b){return !a.basis().station().isBlank()
        &&a.basis().station().equals(b.basis().station())
        &&a.basis().upperMinutes()==b.basis().upperMinutes()
        &&(normalize(a.basis().locality()).startsWith(normalize(b.basis().locality()))||normalize(b.basis().locality()).startsWith(normalize(a.basis().locality())));}
    private static boolean looseAliasMatches(String residence,String key) {
        if(key.matches(".*[동시구역가읍면]$")||residence.endsWith(key))return true;
        return Pattern.compile(Pattern.quote(key)+"(?:동|역|근처|인근|부근|근방|주변|일대|쪽|거주|살|에살|에서살|이에요|이예요|에요|예요|입니다|[일이삼사오육칠팔구십]+동)")
                .matcher(residence).find();
    }
    private static String shortRegion(String value){return normalize(value).replace("특별시","").replace("광역시","")
            .replace("서울시","서울").replace("경기도","경기").replace("인천시","인천");}
    private static boolean regionPrefixMatches(String prefix,String locality) {
        if(shortRegion(locality).contains(prefix))return true;
        // Support 성남 분당 정자동 as well as 성남시 분당구 정자동 without borrowing
        // a same-named neighbourhood from another city. Only registered locality tokens vary.
        var tokens=locality.strip().split("\\s+");if(tokens.length>6)return false;
        var variants=new ArrayList<String>();variants.add("");
        for(String token:tokens) {
            String full=shortRegion(token),shortened=full.replaceFirst("(?:시|군|구)$","");
            var next=new ArrayList<String>();for(String v:variants){next.add(v+full);if(!shortened.equals(full))next.add(v+shortened);}
            variants=next;
        }
        return variants.stream().anyMatch(v->v.contains(prefix));
    }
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
