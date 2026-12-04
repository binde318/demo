package com.portal.demo.controller;

import com.novabank.memo.dto.DocumentResponse;
import com.novabank.memo.entity.DocumentVersion;
import com.novabank.memo.entity.Memo;
import com.novabank.memo.enums.MemoStatus;
import com.novabank.memo.repository.DocumentVersionRepository;
import com.novabank.memo.repository.MemoRepository;
import com.novabank.memo.service.CurrentUser;
import com.novabank.memo.service.DocumentStorage;
import com.novabank.memo.service.MemoMapper;
import com.novabank.memo.service.NotificationService;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.font.*;
import org.springframework.web.bind.annotation.*;

import java.security.MessageDigest;

@RestController
@RequestMapping("/api/memos/{reference}/final-document")
public class FinalDocumentController {
  private final MemoRepository memos; private final DocumentVersionRepository docs;
  private final DocumentStorage storage; private final CurrentUser user; private final NotificationService notifications;
  public FinalDocumentController(MemoRepository memos, DocumentVersionRepository docs, DocumentStorage storage, CurrentUser user, NotificationService notifications) {
    this.memos=memos; this.docs=docs; this.storage=storage; this.user=user; this.notifications=notifications;
  }

  @PostMapping
  public DocumentResponse create(@PathVariable String reference, @RequestParam String outcome, @RequestParam(required=false) String note) throws Exception {
    Memo memo=memos.findByReference(reference).orElseThrow(()->new IllegalArgumentException("Memo not found"));
    boolean request="REQUEST".equalsIgnoreCase(outcome);
    if(!user.hasRole("MEMO_SECRETARIAT") && !(request && memo.getOwnerEmail().equalsIgnoreCase(user.email()))) throw new SecurityException("Secretariat access required");
    requireMatchingOutcome(memo, outcome, request);
    byte[] bytes=render(memo,outcome,note);
    String name=memo.getReference()+"-"+outcome.toLowerCase()+".pdf";
    String key=storage.store(memo.getReference(),name,new ByteArrayInputStream(bytes));
    String hash=java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    DocumentVersion document=docs.save(new DocumentVersion(memo,docs.findMaxVersion(memo)+1,name,"application/pdf",bytes.length,hash,key,user.email(),!request));
    if(!request) notifications.notifyOwner(memo,"Final memo "+outcome.toLowerCase(),"Your final "+outcome.toLowerCase()+" memo is available in the portal.");
    return MemoMapper.document(document);
  }

  private void requireMatchingOutcome(Memo memo, String outcome, boolean request) {
    if (request) return;
    String normalized=outcome == null ? "" : outcome.trim().toUpperCase();
    boolean allowed=("APPROVAL".equals(normalized)&&memo.getStatus()==MemoStatus.APPROVED)
        ||("DECLINE".equals(normalized)&&memo.getStatus()==MemoStatus.DECLINED)
        ||("ADVISORY".equals(normalized)&&memo.getStatus()==MemoStatus.SECRETARIAT_REVIEW&&memo.getConditionalConditions()!=null&&!memo.getConditionalConditions().isBlank());
    if (!allowed) throw new IllegalArgumentException("The selected final document does not match the current memo outcome");
  }

  private byte[] render(Memo memo, String outcome, String note) throws IOException {
    try(ByteArrayOutputStream output=new ByteArrayOutputStream(); PDDocument pdf=new PDDocument()) {
      PDPage page=new PDPage(); pdf.addPage(page);
      try(PDPageContentStream content=new PDPageContentStream(pdf,page)) {
        content.beginText();
        content.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD),16); content.newLineAtOffset(72,740);
        content.showText("NOVA BANK - "+outcome.toUpperCase()+" MEMO");
        content.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA),10.5f); content.newLineAtOffset(0,-36);
        float y=704;
        y=line(content,"Reference",memo.getReference(),y);
        y=line(content,"Subject",memo.getTitle(),y);
        y=line(content,"Originating department",memo.getDepartment(),y);
        y=line(content,"Memo owner",memo.getOwnerName(),y);
        String request=notBlank(memo.getStructuredRequest())?memo.getStructuredRequest():memo.getDescription();
        y=paragraph(content,"Request details",request,y);
        if("ADVISORY".equalsIgnoreCase(outcome)) y=paragraph(content,"Approval conditions",memo.getConditionalConditions(),y);
        if(!"REQUEST".equalsIgnoreCase(outcome)) paragraph(content,"Secretariat outcome",note,y);
        content.endText();
      }
      pdf.save(output); return output.toByteArray();
    }
  }

  private float line(PDPageContentStream content,String label,String value,float y) throws IOException {
    content.showText(label+": "+safe(value)); content.newLineAtOffset(0,-18); return y-18;
  }
  private float paragraph(PDPageContentStream content,String label,String value,float y) throws IOException {
    content.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD),10.5f); content.showText(label+":"); content.newLineAtOffset(0,-16); y-=16;
    content.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA),10.5f);
    String text=safe(value); while(text.length()>88) { int breakAt=text.lastIndexOf(' ',88); if(breakAt<1) breakAt=88; content.showText(text.substring(0,breakAt)); content.newLineAtOffset(0,-14); y-=14; text=text.substring(breakAt).trim(); }
    if(!text.isBlank()) { content.showText(text); content.newLineAtOffset(0,-20); y-=20; }
    return y;
  }
  private boolean notBlank(String value){return value!=null&&!value.isBlank();}
  private String safe(String value){return value==null?"":value.replaceAll("[\\r\\n]+"," ");}
}
