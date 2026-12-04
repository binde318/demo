package com.portal.demo.service;

public interface DocumentStorage { String store(String reference, String fileName, InputStream data) throws IOException; StoredFile open(String key) throws IOException; record StoredFile(InputStream stream, long size){} }
