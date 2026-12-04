package com.portal.demo.repository;

/** Allocates a memo sequence value atomically using the active database's sequence syntax. */
public interface MemoReferenceRepository {
  long nextReferenceNumber();
}
