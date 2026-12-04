package com.novabank.memo.dto;
import com.novabank.memo.enums.GroupType;
public record CommitteeResponse(UUID id,String code,String name,GroupType groupType,Integer defaultSlaDays,List<String> memberEmails,java.util.Map<String,String> memberObjectIds,String chairmanEmail) {}
