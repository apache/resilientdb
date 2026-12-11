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

import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";

export class InvalidDocumentPath extends Error {}

export async function resolveLocalDocument(input: unknown): Promise<string> {
  if (
    typeof input !== "string" ||
    !input.startsWith("documents/") ||
    input.includes("\\") ||
    input.includes("\0") ||
    input.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new InvalidDocumentPath();
  }

  const root = await realpath(join(process.cwd(), "documents"));
  const file = await realpath(join(root, input.slice("documents/".length)));
  const child = relative(root, file);
  if (
    !child ||
    child === ".." ||
    child.startsWith(".." + sep) ||
    isAbsolute(child) ||
    !(await stat(file)).isFile()
  ) {
    throw new InvalidDocumentPath();
  }
  return file;
}

export async function resolveIngestionDocument(input: unknown): Promise<string> {
  // Only the canonical download URLs produced by useDocuments are supported.
  if (
    typeof input === "string" &&
    /^https:\/\/drive\.google\.com\/uc\?export=download&id=[A-Za-z0-9_-]+$/.test(input) &&
    input === input.trim()
  ) {
    return input;
  }
  return resolveLocalDocument(input);
}
