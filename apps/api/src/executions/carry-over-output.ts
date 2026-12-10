import AdmZip from 'adm-zip';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize, relative } from 'node:path';
import { SCREENSHOT_NAME_PATTERN } from '../mail/alert-extras';
import { storageRoot } from '../shared/storage';

type OutputFileRow = { kind: string; filename: string; downloadName: string | null; storagePath: string };

/**
 * "Rodar novamente com a planilha final": copia para a pasta de saída da execução NOVA os arquivos que a anterior já
 * tinha gerado (XMLs, PDFs...), para a saída final trazer tudo num lugar só e não só o que a continuação baixou.
 * Antes, quem continuava uma execução precisava baixar o zip de cada uma.
 *
 * Fica de fora:
 * - a planilha que virou a entrada (o robô grava a versão atualizada dela na saída);
 * - prints de erro (`erro_*.png`), que iriam no e-mail de alerta de uma falha nova como se fossem dela.
 *
 * Execução com saída zipada (2+ arquivos): os arquivos vêm de dentro do output.zip, com as subpastas. Cadeia de
 * continuações acumula (a 3ª recebe o que a 2ª tinha, que já incluía a 1ª). Devolve os caminhos copiados.
 */
export async function carryOverOutputFiles(
  files: OutputFileRow[],
  targetDir: string,
  spreadsheetName: string,
): Promise<string[]> {
  const skip = (relativePath: string) => {
    const name = relativePath.split('/').pop() ?? relativePath;
    return name.toLowerCase() === spreadsheetName.toLowerCase() || SCREENSHOT_NAME_PATTERN.test(name) || name.startsWith('~$');
  };
  // Nunca grava fora da pasta da execução nova (nome de entrada de zip com "..", caminho absoluto).
  const destination = (relativePath: string) => {
    const clean = normalize(relativePath.replaceAll('\\', '/'));
    const full = join(targetDir, clean);
    const rel = relative(targetDir, full);
    return !clean || isAbsolute(clean) || rel.startsWith('..') || isAbsolute(rel) ? null : full;
  };

  const copied: string[] = [];
  for (const file of files.filter((f) => f.kind === 'output')) {
    const source = join(storageRoot, file.storagePath);
    const name = file.downloadName ?? file.filename;

    if (/\.zip$/i.test(file.filename) || /\.zip$/i.test(name)) {
      let zip: AdmZip;
      try {
        zip = new AdmZip(source);
      } catch {
        continue; // zip ausente ou ilegível: segue sem ele (a entrada já foi montada)
      }
      for (const entry of zip.getEntries()) {
        if (entry.isDirectory || skip(entry.entryName)) continue;
        const target = destination(entry.entryName);
        if (!target) continue;
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, entry.getData());
        copied.push(relative(targetDir, target).replaceAll('\\', '/'));
      }
      continue;
    }

    if (skip(name)) continue;
    // Mantém a subpasta em que o robô gravou (executions/<id>/output/<subpasta>/<arquivo>).
    const marker = file.storagePath.replaceAll('\\', '/').indexOf('/output/');
    const target = destination(marker === -1 ? file.filename : file.storagePath.slice(marker + '/output/'.length));
    if (!target) continue;
    try {
      await mkdir(dirname(target), { recursive: true });
      await copyFile(source, target);
      copied.push(relative(targetDir, target).replaceAll('\\', '/'));
    } catch {
      // arquivo apagado do disco: segue com os outros
    }
  }
  return copied;
}
