package com.portal.demo.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
/** Development adapter. Production deployments replace this bean with the SharePoint/Graph adapter. */
@Service @ConditionalOnProperty(name="app.documents.provider",havingValue="local",matchIfMissing=true) public class FileDocumentStorage implements DocumentStorage { private final Path root; public FileDocumentStorage(@Value("${app.documents.root}") String path){root=Paths.get(path).toAbsolutePath().normalize();} public String store(String reference,String fileName,InputStream data)throws IOException{String key=reference+"/"+UUID.randomUUID()+"-"+fileName.replaceAll("[^A-Za-z0-9._-]","_");Path target=root.resolve(key).normalize();if(!target.startsWith(root))throw new IOException("Invalid storage key");Files.createDirectories(target.getParent());Files.copy(data,target,StandardCopyOption.REPLACE_EXISTING);return key;} public StoredFile open(String key)throws IOException{Path target=root.resolve(key).normalize();if(!target.startsWith(root)||!Files.isRegularFile(target))throw new FileNotFoundException();return new StoredFile(Files.newInputStream(target),Files.size(target));} }
