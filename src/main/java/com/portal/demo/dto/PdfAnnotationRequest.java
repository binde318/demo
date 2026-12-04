package com.novabank.memo.dto; import jakarta.validation.constraints.*; public record PdfAnnotationRequest(@Min(1) int page,@NotBlank String strokeData,Boolean ownerVisible){}
