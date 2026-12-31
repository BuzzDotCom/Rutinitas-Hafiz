package com.rutinitas.hafiz.ui.compose

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun HelpManualDialog(
    controller: CoreUiController,
    onDismiss: () -> Unit
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val isEn = controller.isEn
    val booksArr = controller.helpBooks
    val bookCount = booksArr?.length() ?: 0
    var activeBookIdx by remember(controller.helpInitialBookIdx, bookCount) {
        mutableIntStateOf(
            if (bookCount > 0) controller.helpInitialBookIdx.coerceIn(0, bookCount - 1) else 0
        )
    }
    var openChapterIds by remember(activeBookIdx) { mutableStateOf(setOf<String>()) }

    val activeBook = remember(booksArr, activeBookIdx) {
        if (booksArr != null && activeBookIdx in 0 until booksArr.length()) {
            booksArr.optJSONObject(activeBookIdx)
        } else null
    }
    val chapters = remember(activeBook) {
        val list = mutableListOf<JSONObject>()
        val arr = activeBook?.optJSONArray("chapters")
        if (arr != null) {
            for (i in 0 until arr.length()) {
                arr.optJSONObject(i)?.let { list.add(it) }
            }
        }
        list
    }

        Dialog(
            onDismissRequest = onDismiss,
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            ModalTransitionContainer(
                scrimColor = palette.scrim,
                contentAlignment = Alignment.BottomCenter,
                onScrimClick = onDismiss
            ) {
                SurfaceCard(
                    modifier = Modifier
                        .padding(top = 36.dp)
                        .widthIn(max = 560.dp)
                        .fillMaxWidth()
                        .fillMaxHeight()
                        .selectiveShadow(elevation = 16.dp, shape = RoundedCornerShape(22.dp), palette = palette),
                    cornerRadius = 22.dp,
                    contentPadding = PaddingValues(0.dp)
                ) {
                Column(modifier = Modifier.fillMaxSize()) {
                    ModalHeaderBar(
                        title = activeBook?.optString("title", if (isEn) "Help Manual" else "Panduan") ?: (if (isEn) "Help Manual" else "Panduan"),
                        subtitle = if (isEn) "5-book reference guide" else "Panduan lengkap 5 buku",
                        onClose = onDismiss
                    )

                    // Book tabs
                    if (booksArr != null && booksArr.length() > 0) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState())
                                .padding(horizontal = 16.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            for (i in 0 until booksArr.length()) {
                                val b = booksArr.optJSONObject(i) ?: continue
                                val sel = i == activeBookIdx
                                TactileLabelButton(
                                    text = b.optString("tabLabel", b.optString("id", "${i + 1}")),
                                    onClick = { activeBookIdx = i },
                                    isPrimary = sel,
                                    fontSize = 11.sp,
                                    minHeight = 34.dp,
                                    lipHeight = 2.dp,
                                    cornerRadius = 9.dp
                                )
                            }
                        }
                    }

                    if (booksArr == null) {
                        Box(
                            modifier = Modifier.fillMaxSize(),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = if (isEn) "Loading guide..." else "Memuat panduan...",
                                color = palette.textMuted,
                                fontFamily = fonts.sans,
                                fontSize = 13.sp
                            )
                        }
                    } else {
                        LazyColumn(
                            modifier = Modifier.weight(1f).fillMaxWidth(),
                            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 32.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            items(chapters, key = { it.optString("id", it.hashCode().toString()) }) { chapter ->
                                val cid = chapter.optString("id", chapter.optString("title"))
                                val isOpen = openChapterIds.contains(cid) || (chapters.indexOf(chapter) == 0 && openChapterIds.isEmpty())
                                SurfaceCard(contentPadding = PaddingValues(0.dp)) {
                                    Column {
                                        TactileSurfaceTap(
                                            onClick = {
                                                openChapterIds = if (isOpen) {
                                                    openChapterIds - cid
                                                } else {
                                                    openChapterIds + cid
                                                }
                                            },
                                            isPrimary = false,
                                            pressedScale = 0.985f,
                                            pressedShiftY = 1.dp,
                                            modifier = Modifier.fillMaxWidth()
                                        ) {
                                            Row(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .padding(14.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.SpaceBetween
                                            ) {
                                                Column(modifier = Modifier.weight(1f)) {
                                                    Text(
                                                        text = chapter.optString("title", ""),
                                                        color = if (isOpen) palette.accentText else palette.textPrimary,
                                                        fontFamily = fonts.sans,
                                                        fontWeight = FontWeight.Bold,
                                                        fontSize = 14.sp
                                                    )
                                                    val sub = chapter.optString("subtitle", "")
                                                    if (sub.isNotBlank()) {
                                                        Text(
                                                            text = sub,
                                                            color = palette.textMuted,
                                                            fontFamily = fonts.sans,
                                                            fontSize = 11.sp
                                                        )
                                                    }
                                                }
                                                NavIcon(
                                                    kind = if (isOpen) "chevron_up" else "chevron_down",
                                                    tint = if (isOpen) palette.accentText else palette.textMuted,
                                                    modifier = Modifier.size(18.dp)
                                                )
                                            }
                                        }
                                        if (isOpen) {
                                            Column(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .border(BorderStroke(0.5.dp, palette.borderHairline))
                                                    .padding(14.dp),
                                                verticalArrangement = Arrangement.spacedBy(8.dp)
                                            ) {
                                                val blocks = chapter.optJSONArray("blocks")
                                                if (blocks != null) {
                                                    for (bi in 0 until blocks.length()) {
                                                        val blk = blocks.optJSONObject(bi) ?: continue
                                                        HelpBlockView(blk)
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HelpBlockView(block: JSONObject) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    when (block.optString("type", "p")) {
        "p" -> {
            val text = buildRichParts(block.optJSONArray("parts"), palette.textPrimary)
            Text(
                text = text,
                color = palette.textSecondary,
                fontFamily = fonts.sans,
                fontSize = 13.sp,
                lineHeight = 19.sp
            )
        }
        "ul", "ol" -> {
            val ordered = block.optString("type") == "ol"
            val items = block.optJSONArray("items")
            if (items != null) {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    for (i in 0 until items.length()) {
                        val parts = items.optJSONArray(i)
                        val rich = buildRichParts(parts, palette.textPrimary)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                text = if (ordered) "${i + 1}." else "•",
                                color = palette.accentText,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                            Text(
                                text = rich,
                                color = palette.textSecondary,
                                fontFamily = fonts.sans,
                                fontSize = 12.sp,
                                lineHeight = 18.sp,
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                }
            }
        }
        "example" -> {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(palette.accentSoft)
                    .border(BorderStroke(1.dp, palette.accentBorder), RoundedCornerShape(10.dp))
                    .padding(10.dp),
                verticalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                val title = block.optString("title", "")
                if (title.isNotBlank()) {
                    Text(
                        text = title,
                        color = palette.accentText,
                        fontFamily = fonts.sans,
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.sp
                    )
                }
                val items = block.optJSONArray("items")
                if (items != null) {
                    for (i in 0 until items.length()) {
                        val rich = buildRichParts(items.optJSONArray(i), palette.textPrimary)
                        Text(
                            text = rich,
                            color = palette.textSecondary,
                            fontFamily = fonts.sans,
                            fontSize = 12.sp,
                            lineHeight = 17.sp
                        )
                    }
                }
            }
        }
        "note" -> {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(palette.logWell)
                    .border(BorderStroke(1.dp, palette.borderMid), RoundedCornerShape(10.dp))
                    .padding(10.dp)
            ) {
                Text(
                    text = buildRichParts(block.optJSONArray("parts"), palette.textPrimary),
                    color = palette.textSecondary,
                    fontFamily = fonts.sans,
                    fontSize = 12.sp,
                    lineHeight = 17.sp
                )
            }
        }
    }
}

private fun buildRichParts(parts: JSONArray?, boldColor: androidx.compose.ui.graphics.Color): AnnotatedString {
    if (parts == null) return AnnotatedString("")
    return buildAnnotatedString {
        for (i in 0 until parts.length()) {
            val item = parts.opt(i)
            when (item) {
                is String -> append(item)
                is JSONArray -> {
                    val tag = item.optString(0, "")
                    val content = item.optString(1, "")
                    if (tag == "b") {
                        withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = boldColor)) {
                            append(content)
                        }
                    } else {
                        append(content)
                    }
                }
                else -> if (item != null) append(item.toString())
            }
        }
    }
}
