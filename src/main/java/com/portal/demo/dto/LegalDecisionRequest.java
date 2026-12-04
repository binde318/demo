package com.novabank.memo.dto;

import com.novabank.memo.enums.Decision;
import jakarta.validation.constraints.*;
public record LegalDecisionRequest(@NotNull Decision decision,@Size(max=2000) String comment) {}
