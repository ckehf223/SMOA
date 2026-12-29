package com.smoa.intake.persistence;

import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface YeobeakIntakeMapper {
    java.util.List<Map<String,Object>> members(String date);
    java.util.List<Map<String,Object>> viewerMembers(@Param("date") String date, @Param("regionCode") String regionCode);
    String findApplication(String applicationId);

    String findArchivedApplication(String applicationId);
    String findDeletedApplication(String applicationId);

    Long findConsentDocument(String version);

    int insertSheet(Map<String, Object> row);

    int insertPerson(Map<String, Object> row);

    int linkPerson(Map<String, Object> row);

    int insertFinding(Map<String, Object> row);

    int insertConsent(Map<String, Object> row);

    boolean callingOnly(String applicationId);
    int attachPersonPhone(Map<String,Object> row);
    int archiveDailyApplication(Map<String,Object> row);

    int archiveApplication(String applicationId);
}
