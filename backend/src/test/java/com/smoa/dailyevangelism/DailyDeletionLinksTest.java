package com.smoa.dailyevangelism;
import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.callingsheet.CallingSheetAad;
class DailyDeletionLinksTest {
    ContactVault vault(){var e=new MockEnvironment();e.setActiveProfiles("local-memory");return new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),e);}
    @Test void onlyTheCompleteContactCanResolveAnUnlinkedCandidate(){
        var v=vault();var p=Map.<String,Object>of("PERSON_ID",1L,"PHONE_ENC",v.sealText("01000001234","SMOA:v1:PERSON_MSTR:1:PHONE_ENC"));
        var same=Map.<String,Object>of("SHEET_ID",3L,"PHONE_ENC",v.sealText("010-0000-1234",CallingSheetAad.phone("SYSTEM",3)));
        var different=Map.<String,Object>of("SHEET_ID",4L,"PHONE_ENC",v.sealText("01099991234",CallingSheetAad.phone("SYSTEM",4)));
        assertThat(DailyDeletionLinks.resolve(v,"SYSTEM",p,List.of(same,different))).containsExactly(3L);
        assertThat(DailyDeletionLinks.resolve(v,"SYSTEM",Map.of("PERSON_ID",1L),List.of(same))).isEmpty();
        var linked=new HashMap<>(same);linked.put("PERSON_ID",2L);
        assertThat(DailyDeletionLinks.resolve(v,"SYSTEM",p,List.of(linked))).isEmpty();
    }
    @Test void invalidCiphertextCannotSilentlyApproveTheWrongSheet(){
        var v=vault();var p=Map.<String,Object>of("PERSON_ID",1L,"PHONE_ENC",v.sealText("01000001234","SMOA:v1:PERSON_MSTR:1:PHONE_ENC"));
        var wrong=Map.<String,Object>of("SHEET_ID",3L,"PHONE_ENC",v.sealText("01000001234",CallingSheetAad.phone("SYSTEM",99)));
        assertThatThrownBy(()->DailyDeletionLinks.resolve(v,"SYSTEM",p,List.of(wrong))).isInstanceOf(com.smoa.common.ApiException.class);
    }
}
