package com.novabank.memo.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

public record SlaPolicyRequest(@Min(1) @Max(365) int defaultDays) { }
