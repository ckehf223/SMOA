package com.smoa.intake.qualification;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

public record QualificationRules(boolean enabled, List<AgeBand> ages, int maxTravelMinutes, int travelValidityDays,
        List<String> blockedStudentFields, List<String> blockedJobs, List<String> allowedStudentFields,
        List<String> allowedJobs, List<TravelProfile> travelProfiles, String revision, List<FieldProfile> fieldProfiles) {
    public QualificationRules {
        if(fieldProfiles==null)fieldProfiles=QualificationFields.defaults();
    }
    public QualificationRules(boolean enabled,List<AgeBand> ages,int maxTravelMinutes,int travelValidityDays,
            List<String> blockedStudentFields,List<String> blockedJobs,List<String> allowedStudentFields,
            List<String> allowedJobs,List<TravelProfile> travelProfiles,String revision) {
        this(enabled,ages,maxTravelMinutes,travelValidityDays,blockedStudentFields,blockedJobs,allowedStudentFields,allowedJobs,travelProfiles,revision,null);
    }
    public record FieldProfile(String id,String kind,String label,List<String> aliases,String tendency,int priority,String reason,List<String> sourceUrls) {}
    public static final List<String> SLOTS=List.of("MON_AM","MON_PM","WED_AM","WED_PM","FRI_AM","FRI_PM");
    public record AgeBand(int year,int minimum,int maximum) {}
    public record TravelSample(String slot,int minutes) {}
    public record TravelProfile(String id,String label,List<String> aliases,List<TravelSample> samples,
            String sourceUrl,LocalDate checkedAt,TravelBasis basis) {
        public TravelProfile(String id,String label,List<String> aliases,List<TravelSample> samples,String sourceUrl,LocalDate checkedAt) {
            this(id,label,aliases,samples,sourceUrl,checkedAt,null);
        }
        public boolean estimated(){return basis!=null&&"BASELINE_ESTIMATE".equals(basis.type());}
        public boolean approved(){return basis!=null&&"MAP_APPROVED".equals(basis.type());}
    }
    public record TravelBasis(String type,String version,String locality,String station,String path,
            int lowerMinutes,int upperMinutes,String notes,String scope) {}
    public record Facts(String birthAnswer,String occupation,String field,String availability,String residence,
            Map<String,Boolean> slots,String travelProfileId) {}
    public record Check(String code,String verdict,String label,String detail) {}
    public record Result(String decision,Integer koreanAge,List<Check> checks,List<String> eligibleSessions,
            String rulesRevision,LocalDate referenceDate) {}
    public static QualificationRules defaults() {
        var excluded=List.of("운동선수","악기","기악","관현악","피아노","바이올린","비올라","첼로","플루트",
                "클라리넷","트럼펫","트롬본","타악","연기","배우","작곡","무용","의료","의예","의학","의대","의사","간호");
        return new QualificationRules(true,List.of(new AgeBand(2026,19,30),new AgeBand(2027,20,30)),45,90,
                excluded,excluded,List.of(),List.of(),List.of(),"default-20261207");
    }
}
