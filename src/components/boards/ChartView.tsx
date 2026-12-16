import SvgChart, { SVGRenderer } from '@wuba/react-native-echarts/svgChart';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from 'react-native-paper';

import { chartOption, type ChartData, type ChartTheme } from '../../charts/chartOption';

echarts.use([SVGRenderer, LineChart, BarChart, GridComponent, LegendComponent, TooltipComponent]);

// The chart last touched: touching another hides its readings, so one tooltip shows at a time.
let lastTouched: echarts.ECharts | null = null;

/**
 * Draws a chart tile with ECharts (jarvis-server docs/CHART-TILES.md C9), from the same options
 * the web uses. Tapping shows the readings at that point. The label is the chart's text
 * summary; the drawing itself is hidden from screen readers.
 */
const ChartView: React.FC<{ data: ChartData; height: number; label: string; testID?: string }> = ({ data, height, label, testID }) => {
  const theme = useTheme();
  const ref = useRef<any>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const [width, setWidth] = useState(0);
  const t: ChartTheme = useMemo(
    () => ({
      dark: theme.dark,
      text: theme.colors.onSurface,
      muted: theme.colors.onSurfaceVariant,
      grid: theme.colors.outlineVariant,
      surface: theme.colors.elevation.level3,
    }),
    [theme],
  );
  // Made once its width is known; a poll's new data or a theme change only updates it.
  useEffect(() => {
    if (!ref.current || !width) return;
    const c = echarts.init(ref.current, undefined, { renderer: 'svg', width, height });
    chart.current = c;
    return () => {
      if (lastTouched === c) lastTouched = null;
      c.dispose();
      chart.current = null;
    };
  }, [width, height]);
  useEffect(() => {
    chart.current?.setOption(chartOption(data, { ...t, width }), { notMerge: true });
  }, [data, t, width, height]);
  const touched = () => {
    if (lastTouched && lastTouched !== chart.current) {
      lastTouched.dispatchAction({ type: 'hideTip' });
      lastTouched.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
    }
    lastTouched = chart.current;
  };
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ height }}
      onTouchStart={touched}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <SvgChart ref={ref} />
      </View>
    </View>
  );
};

export default ChartView;
