package com.smoa.intake.qualification;

import java.util.Arrays;
import java.util.List;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.intake.qualification.QualificationRules.FieldProfile;

/** Versioned, editable heuristics, loaded once; there is no external inference service. */
final class QualificationFields {
    private QualificationFields() {}
    private static final class Holder {
        static final List<FieldProfile> VALUE=load();
        private static List<FieldProfile> load(){
            try(var in=QualificationFields.class.getResourceAsStream("/data/qualification-fields-20261207.json")) {
                var json=new ObjectMapper();return List.copyOf(Arrays.asList(json.treeToValue(json.readTree(in).get("profiles"),FieldProfile[].class)));
            }catch(Exception e){throw new IllegalStateException("Bundled qualification fields are unavailable",e);}
        }
    }
    static List<FieldProfile> defaults(){return Holder.VALUE;}
}
