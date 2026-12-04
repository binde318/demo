package com.novabank.memo.dto;

/** A safe, minimal representation of a person returned from Microsoft Entra ID. */
public record DirectoryUserResponse(String id, String displayName, String email) {}
