package main

// The title modules register their servlets and readers in init().
import (
	_ "github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni"
	_ "github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniread"
	_ "github.com/PolarisPyra/Cozynet/backend/internal/titles/cm"
	_ "github.com/PolarisPyra/Cozynet/backend/internal/titles/idac"
	_ "github.com/PolarisPyra/Cozynet/backend/internal/titles/mai2"
	_ "github.com/PolarisPyra/Cozynet/backend/internal/titles/ongeki"
	_ "github.com/PolarisPyra/Cozynet/backend/internal/titles/popn"
)
