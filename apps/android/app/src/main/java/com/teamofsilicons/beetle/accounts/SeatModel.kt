package com.teamofsilicons.beetle.accounts

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.teamofsilicons.beetle.Beetle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.plus

/** What a page holds for one account: made while that account is on screen, and its own also once another one is. */
abstract class SeatModel : ViewModel() {
    val seat: Seat = Beetle.seat
    /** Runs for [seat] until the page is gone for good. */
    protected val scope: CoroutineScope = viewModelScope + seat.bound
}
