package com.novabank.memo.dto;

import com.novabank.memo.enums.GroupType;
import jakarta.validation.constraints.*;
public record CommitteeRequest(@NotBlank @Size(max=30) String code,@NotBlank @Size(max=200) String name,GroupType groupType,@Min(1) @Max(365) Integer defaultSlaDays,List<@Email @Size(max=320) String> memberEmails,java.util.Map<@Email @Size(max=320) String,@jakarta.validation.constraints.Pattern(regexp="^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$") String> memberObjectIds,@Email @Size(max=320) String chairmanEmail) {}
