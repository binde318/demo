package com.portal.demo.repository; import com.novabank.memo.entity.*;
import org.springframework.data.jpa.repository.JpaRepository; public interface PdfAnnotationRepository extends JpaRepository<PdfAnnotation,UUID>{List<PdfAnnotation> findByMemoOrderByCreatedAtAsc(Memo memo);}
