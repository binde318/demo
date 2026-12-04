package com.novabank.memo.dto;

import com.novabank.memo.enums.Decision;
import jakarta.validation.constraints.*;

public record StepDecisionRequest(@NotNull Decision decision,@NotBlank @Size(max=2000) String comment,LocalDate nextMeetingDate) {}
