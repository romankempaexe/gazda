-- Zdravko: dávkovanie doplnkov výživy (vitamíny, probiotiká …) popri liekoch.
ALTER TABLE zdravko_courses ADD COLUMN kind TEXT NOT NULL DEFAULT 'drug'; -- drug | supplement
ALTER TABLE zdravko_courses ADD COLUMN meal TEXT NOT NULL DEFAULT ''; -- '' | empty (nalačno) | before | with | after | any
ALTER TABLE zdravko_courses ADD COLUMN notify_to TEXT NOT NULL DEFAULT ''; -- '' = celej rodine, inak e-mail (len jemu)
