package com.novabank.memo.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ResendNotificationRequest(@NotBlank @Email @Size(max = 320) String recipient) {}
