package com.novabank.memo.dto;

import com.novabank.memo.enums.RouteStepType;
import jakarta.validation.constraints.*;
public record RouteStepRequest(@NotNull RouteStepType type,@NotBlank @Size(max=200) String targetName,@Min(1) @Max(365) Integer slaDays) {}
