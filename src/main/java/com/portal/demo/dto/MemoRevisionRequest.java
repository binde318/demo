package com.novabank.memo.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Owner-editable memo fields while a returned memo is being revised. */
public record MemoRevisionRequest(
    @NotBlank @Size(max = 500) String title,
    @NotBlank @Size(max = 200) String department,
    @Size(max = 4000) String description,
    @Size(max = 2000) String decisionRequested) {}
