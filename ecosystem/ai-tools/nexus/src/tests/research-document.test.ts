/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET } from "../app/api/research/files/[...path]/route";
import {
  InvalidDocumentPath, resolveIngestionDocument, resolveLocalDocument,
} from "../lib/research-document";

test("download and indexing share the local document boundary", async (t) => {
  const previous = process.cwd();
  const root = await mkdtemp(join(tmpdir(), "nexus-documents-"));
  t.after(async () => {
    process.chdir(previous);
    await rm(root, { recursive: true, force: true });
  });
  process.chdir(root);
  await mkdir("documents/notes", { recursive: true });
  await writeFile("documents/notes/sample.pdf", "fixture");
  await writeFile("outside.txt", "fixture");
  await symlink(join(root, "outside.txt"), "documents/link");
  for (const resolve of [resolveLocalDocument, resolveIngestionDocument]) {
    assert.equal(await resolve("documents/notes/sample.pdf"),
      await realpath("documents/notes/sample.pdf"));
    for (const invalid of [null, join(root, "outside.txt"), "documents/../outside.txt",
                           "documents/link", "documents/notes"]) {
      await assert.rejects(resolve(invalid), InvalidDocumentPath);
    }
  }
  const download = (path: string[]) =>
    GET(new NextRequest("https://example.org"), { params: Promise.resolve({ path }) });
  const response = await download(["documents", "notes", "sample.pdf"]);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "application/pdf");
  assert.equal(await response.text(), "fixture");
  assert.equal((await download(["documents", "link"])).status, 403);
});

test("only indexing accepts the research UI's Drive URL format", async () => {
  const url = "https://drive.google.com/uc?export=download&id=sample_1";
  assert.equal(await resolveIngestionDocument(url), url);
  await assert.rejects(resolveLocalDocument(url), InvalidDocumentPath);
  await assert.rejects(resolveIngestionDocument("https://example.org/document"),
    InvalidDocumentPath);
});
