package com.novabank.memo.dto; import jakarta.validation.constraints.*; public record MemoCommentRequest(@NotBlank @Size(max=4000) String text,Boolean ownerVisible) {}
