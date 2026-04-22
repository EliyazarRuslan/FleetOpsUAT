package com.goldbell.fleetops

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import com.goldbell.fleetops.ui.AppNavGraph
import com.goldbell.fleetops.ui.theme.FleetOpsTheme
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            FleetOpsTheme {
                AppNavGraph()
            }
        }
    }
}
