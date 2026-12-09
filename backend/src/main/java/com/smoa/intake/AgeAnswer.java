package com.smoa.intake;

import java.text.Normalizer;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Objects;
import java.util.regex.Pattern;

/** Korean free-form age answers. Original text is never replaced by this interpretation. */
public record AgeAnswer(LocalDate birthDate, Integer birthYear, Integer koreanAge) {
    private static final AgeAnswer UNKNOWN=new AgeAnswer(null,null,null);
    public static AgeAnswer parse(String raw,LocalDate reference) {
        if(reference==null)return UNKNOWN;
        String s=Normalizer.normalize(Objects.toString(raw,""),Normalizer.Form.NFKC).replaceAll("\\s+","");
        if(s.isEmpty()||s.contains("만"))return UNKNOWN;
        try {
            LocalDate birth=null;
            if(s.matches("[0-9]{8}"))birth=LocalDate.parse(s,DateTimeFormatter.BASIC_ISO_DATE);
            else if(s.matches("[0-9]{6}"))birth=LocalDate.of(year(s.substring(0,2),reference),Integer.parseInt(s.substring(2,4)),Integer.parseInt(s.substring(4,6)));
            else {
                var date=Pattern.compile("([0-9]{2}|[0-9]{4})[./년-]([0-9]{1,2})[./월-]([0-9]{1,2})[.일]?").matcher(s);
                if(date.matches())birth=LocalDate.of(year(date.group(1),reference),Integer.parseInt(date.group(2)),Integer.parseInt(date.group(3)));
            }
            if(birth!=null)return birth.isAfter(reference)?UNKNOWN:born(birth,birth.getYear(),reference);
            // A partial birth answer such as 04.02 supplies a year, never an invented day.
            var partial=Pattern.compile("([0-9]{2}|[0-9]{4})[./년-]([0-9]{1,2})[.월]?").matcher(s);
            if(partial.matches()) {
                int month=Integer.parseInt(partial.group(2));
                return month>=1&&month<=12?born(null,year(partial.group(1),reference),reference):UNKNOWN;
            }
            var born=Pattern.compile("([0-9]{4})(?:년생?|생)?|([0-9]{2})(?:년생?|생)").matcher(s);
            if(born.matches())return born(null,year(born.group(1)!=null?born.group(1):born.group(2),reference),reference);
            // Bare 00~09 are birth years; bare 10~120 are ages. Other two-digit years require 년생.
            if(s.matches("0[0-9]"))return born(null,year(s,reference),reference);
            var age=Pattern.compile("(?:한국나이)?([1-9][0-9]{0,2})(?:세|살)?").matcher(s);
            if(age.matches()){int n=Integer.parseInt(age.group(1));if(n<=120)return new AgeAnswer(null,null,n);}
        }catch(DateTimeException|NumberFormatException ignored){return UNKNOWN;}
        return UNKNOWN;
    }
    private static int year(String text,LocalDate date){int n=Integer.parseInt(text);if(text.length()==2){n+=date.getYear()/100*100;if(n>date.getYear())n-=100;}return n;}
    private static AgeAnswer born(LocalDate birth,int year,LocalDate date){int n=date.getYear()-year+1;return year>=1900&&n>=1&&n<=120?new AgeAnswer(birth,year,n):UNKNOWN;}
}
