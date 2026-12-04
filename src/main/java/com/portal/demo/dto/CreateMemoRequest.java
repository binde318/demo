package com.novabank.memo.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

public record CreateMemoRequest(@NotBlank @Size(max=500) String title,@NotBlank @Size(max=200) String department,@Size(max=4000) String description,@Size(max=2000) String decisionRequested,@Size(max=4000) String structuredRequest,String sourceDocumentMode,boolean boardEscalationRequired,@Min(1) @Max(365) Integer slaDays,List<@Valid RouteStepRequest> route) {}
