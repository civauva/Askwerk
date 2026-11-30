// SPDX-License-Identifier: AGPL-3.0-only
// Tests run in parallel with the other layers (bin/test-all.sh); on a busy machine findBy and waitFor get 5 s, not 1 s (AWK-91: 3 s was still short under the full run).
import { configure } from "@testing-library/react";

configure({ asyncUtilTimeout: 5000 });
