package com.novabank.memo.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

public record RouteUpdateRequest(List<@Valid RouteStepRequest> route,@NotBlank @Size(max=2000) String reason,@NotNull Boolean boardEscalationRequired,@Min(1) @Max(365) Integer slaDays) {}
