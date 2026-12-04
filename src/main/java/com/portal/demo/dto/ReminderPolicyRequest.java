package com.novabank.memo.dto;

import com.novabank.memo.enums.RouteStepType;
import jakarta.validation.constraints.*;
public record ReminderPolicyRequest(@NotNull RouteStepType stepType,@Min(1) @Max(8760) int thresholdHours,@Min(1) @Max(8760) int repeatHours,@Size(max=2000) String recipients,boolean enabled) {}
