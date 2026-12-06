package com.smoa.analytics;

import static org.assertj.core.api.Assertions.*;
import com.smoa.common.ApiException;
import org.junit.jupiter.api.Test;

class TargetAgeFilterTest {
    @Test void inclusiveBoundsAndOpenEndsPreserveUnknownOnlyWithoutBounds() {
        var all=new TargetAgeFilter(null,null,false);
        assertThat(all.includes(null)).isTrue();
        var range=new TargetAgeFilter(20,29,false);
        assertThat(range.includes(20)).isTrue();assertThat(range.includes(29)).isTrue();
        assertThat(range.includes(19)).isFalse();assertThat(range.includes(30)).isFalse();assertThat(range.includes(null)).isFalse();
        assertThat(new TargetAgeFilter(0,null,false).includes(0)).isTrue();
        assertThat(new TargetAgeFilter(null,120,false).includes(120)).isTrue();
        var unknown=new TargetAgeFilter(null,null,true);
        assertThat(unknown.includes(null)).isTrue();assertThat(unknown.includes(-1)).isTrue();assertThat(unknown.includes(121)).isTrue();
        assertThat(unknown.includes(0)).isFalse();assertThat(unknown.includes(120)).isFalse();
    }
    @Test void malformedOrContradictoryConditionsFailBeforeQueries() {
        for(var values:java.util.List.of(new Integer[]{-1,null},new Integer[]{null,121},new Integer[]{30,20})) {
            assertThatThrownBy(()->new TargetAgeFilter(values[0],values[1],false)).isInstanceOf(ApiException.class);
        }
        assertThatThrownBy(()->new TargetAgeFilter(20,null,true)).isInstanceOf(ApiException.class);
    }
}
