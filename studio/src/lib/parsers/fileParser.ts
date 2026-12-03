// File parsers for docx, hwpx, txt

export async function parseFile(file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'txt': return parseTxt(file);
    case 'docx': return parseDocx(file);
    case 'hwpx': return parseHwpx(file);
    case 'hwp': return parseHwpFallback(file);
    default: return parseTxt(file); // fallback
  }
}

async function parseTxt(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve((e.target?.result as string) || '');
    reader.onerror = reject;
    reader.readAsText(file, 'UTF-8');
  });
}

async function parseDocx(file: File): Promise<string> {
  try {
    // Dynamic import to avoid SSR issues
    const mammoth = await import('mammoth');
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    return result.value;
  } catch (e) {
    console.error('DOCX parse error:', e);
    throw new Error('.docx 파일을 읽을 수 없습니다.');
  }
}

async function parseHwpx(file: File): Promise<string> {
  try {
    const JSZip = (await import('jszip')).default;
    const arrayBuffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(arrayBuffer);

    // HWPX stores body in Contents/section*.xml
    const sections: string[] = [];
    const files = Object.keys(zip.files).filter(
      f => f.startsWith('Contents/') && f.endsWith('.xml') && f.includes('section')
    );
    files.sort();

    for (const filename of files) {
      const xml = await zip.files[filename].async('text');
      // Extract text from hp:t elements
      const textMatches = xml.match(/<hp:t[^>]*>([^<]*)<\/hp:t>/g) || [];
      const text = textMatches
        .map(m => m.replace(/<[^>]+>/g, ''))
        .join('');
      sections.push(text);
    }

    return sections.join('\n');
  } catch (e) {
    console.error('HWPX parse error:', e);
    throw new Error('.hwpx 파일을 읽을 수 없습니다.');
  }
}

async function parseHwpFallback(file: File): Promise<string> {
  throw new Error('.hwp (구버전) 파일은 지원되지 않습니다. .hwpx로 저장 후 업로드해주세요.');
}
