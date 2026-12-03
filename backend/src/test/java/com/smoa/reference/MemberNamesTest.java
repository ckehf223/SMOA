package com.smoa.reference;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.List;
import org.junit.jupiter.api.Test;

class MemberNamesTest {
    @Test void omittedLatinSuffixMatchesButExactNamesAndDistinctPeopleStaySeparate() {
        assertThat(MemberNames.matching(List.of("가상성명D"),"가상성명",name->name)).containsExactly("가상성명D");
        assertThat(MemberNames.matching(List.of("가상성명AB")," 가상 성명 ",name->name)).containsExactly("가상성명AB");
        assertThat(MemberNames.matching(List.of("가상성명D","가상성명A"),"가상성명",name->name)).hasSize(2);
        assertThat(MemberNames.matching(List.of("가상성명D","가상성명"),"가상성명",name->name)).containsExactly("가상성명");
        assertThat(MemberNames.matching(List.of("가상성명D"),"가상성명C",name->name)).isEmpty();
        assertThat(MemberNames.matching(List.of("가상성명D"),"가상성명ｄ",name->name)).containsExactly("가상성명D");
        assertThat(MemberNames.matching(List.of("JohnD"),"John",name->name)).isEmpty();
    }
}
